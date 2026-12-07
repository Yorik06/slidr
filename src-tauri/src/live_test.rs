//! Live test against a real GitHub repository (opt-in, never runs in CI):
//!
//!   SLIDR_LIVE_REPO=owner/empty-private-repo SLIDR_LIVE_TOKEN=$(gh auth token) \
//!     cargo test live_github -- --ignored --nocapture
//!
//! Uploads two media files to Git LFS, commits a show + manifest + pointers to an *empty* repo,
//! checks idempotence and conflict detection, then downloads the media back and verifies it.

use std::path::Path;
use std::sync::Arc;

use crate::github::{commit, get_file, Api, CommitFile, ErrorKind};
use crate::keychain::Token;
use crate::lfs::{download, upload, LfsObject};

async fn hash(path: &Path) -> (String, u64) {
    crate::lfs::tests_support::hash(path).await
}

#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn live_github() {
    let repo_full = std::env::var("SLIDR_LIVE_REPO").expect("SLIDR_LIVE_REPO");
    let (owner, repo) = repo_full.split_once('/').expect("owner/repo");
    let api = Api::with_token(Token::new(std::env::var("SLIDR_LIVE_TOKEN").expect("SLIDR_LIVE_TOKEN")));
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../e2e/fixtures");
    let files = ["sunset.jpg", "clip.mp4"];
    let mut objects = Vec::new();
    for f in files {
        let p = fixtures.join(f);
        let (oid, size) = hash(&p).await;
        objects.push(LfsObject { oid, size, path: p.to_string_lossy().into_owned() });
    }
    let quiet = Arc::new(|_: &'static str, _: u64, _: u64, _: &str| {});

    let n = upload(&api, owner, repo, &objects, quiet.clone()).await.map_err(|e| e.message).expect("upload");
    println!("uploaded {n}");
    let again = upload(&api, owner, repo, &objects, quiet.clone()).await.map_err(|e| e.message).expect("upload again");
    assert_eq!(again, 0, "objects already on GitHub are not uploaded twice");

    let show = "{\"format\":\"slidr\"}\n".to_string();
    let pointer = |o: &LfsObject| format!("version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize {}\n", o.oid, o.size);
    let commit_files = vec![
        CommitFile { path: ".gitattributes".into(), content: Some("*.jpg filter=lfs diff=lfs merge=lfs -text\n*.mp4 filter=lfs diff=lfs merge=lfs -text\n".into()) },
        CommitFile { path: "shows/test.slidr".into(), content: Some(show.clone()) },
        CommitFile { path: "shows/test.media.json".into(), content: Some("{}\n".into()) },
        CommitFile { path: "shows/photos/sunset.jpg".into(), content: Some(pointer(&objects[0])) },
        CommitFile { path: "shows/media/clip.mp4".into(), content: Some(pointer(&objects[1])) },
    ];
    let c1 = commit(&api, owner, repo, "main", "Live test: add show", &commit_files, None).await.map_err(|e| e.message).expect("commit");
    println!("commit {}", c1.commit_url);
    let got = get_file(&api, owner, repo, "main", "shows/test.slidr").await.map_err(|e| e.message).expect("get").expect("exists");
    assert_eq!(got.content, show);

    // A stale expected head is a conflict; the right one succeeds (and can delete files).
    let del = vec![CommitFile { path: "shows/test.media.json".into(), content: None }];
    let stale = commit(&api, owner, repo, "main", "should fail", &del, Some("0".repeat(40))).await;
    assert!(matches!(stale, Err(ref e) if e.kind == ErrorKind::Conflict), "stale head → conflict");
    commit(&api, owner, repo, "main", "Live test: delete manifest", &del, Some(c1.commit_sha.clone())).await.map_err(|e| e.message).expect("commit 2");
    assert!(get_file(&api, owner, repo, "main", "shows/test.media.json").await.map_err(|e| e.message).expect("get").is_none());

    let dir = std::env::temp_dir().join(format!("slidr-live-{}", std::process::id()));
    let targets: Vec<LfsObject> = objects
        .iter()
        .zip(files)
        .map(|(o, f)| LfsObject { oid: o.oid.clone(), size: o.size, path: dir.join("sub").join(f).to_string_lossy().into_owned() })
        .collect();
    let n = download(&api, owner, repo, &targets, quiet.clone()).await.map_err(|e| e.message).expect("download");
    assert_eq!(n, 2);
    for (t, o) in targets.iter().zip(&objects) {
        assert_eq!(hash(Path::new(&t.path)).await, (o.oid.clone(), o.size));
    }
    assert_eq!(download(&api, owner, repo, &targets, quiet).await.map_err(|e| e.message).expect("download again"), 0, "intact files are skipped");
    std::fs::remove_dir_all(dir).unwrap();
    println!("live test passed");
}
