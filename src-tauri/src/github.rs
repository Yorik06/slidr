//! GitHub integration: OAuth Device Flow sign-in and repository file access via the REST API.
//!
//! All HTTP calls happen here so the access token never reaches the webview. The token lives in
//! the OS keychain (see keychain.rs) and is attached to requests in `Api::send` only.

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use reqwest::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::keychain::{self, Token};

const API: &str = "https://api.github.com";
const USER_AGENT: &str = concat!("Slidr/", env!("CARGO_PKG_VERSION"));
/// OAuth scope needed to read and write repository contents (public and private).
const SCOPE: &str = "repo";

/// Client ID baked in at build time (`SLIDR_GITHUB_CLIENT_ID`). Users can also enter one in the app.
#[tauri::command]
pub fn gh_builtin_client_id() -> Option<String> {
    option_env!("SLIDR_GITHUB_CLIENT_ID").filter(|s| !s.is_empty()).map(str::to_owned)
}

// ---------- Errors ----------

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    /// Not signed in, or the token was revoked.
    Auth,
    /// The file changed on GitHub since it was last pulled.
    Conflict,
    NotFound,
    Network,
    Other,
}

#[derive(Debug, Serialize)]
pub struct GhError {
    pub kind: ErrorKind,
    pub message: String,
}

impl GhError {
    pub(crate) fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        GhError { kind, message: message.into() }
    }
}

pub(crate) type GhResult<T> = Result<T, GhError>;

/// Map an HTTP status to an error kind. Contents API answers 409 (and sometimes 422 with a
/// "sha" message) when the `sha` we send is not the file's current one.
pub fn classify_status(status: u16, body: &str) -> ErrorKind {
    match status {
        401 => ErrorKind::Auth,
        403 if body.contains("rate limit") => ErrorKind::Other,
        403 => ErrorKind::Auth,
        404 => ErrorKind::NotFound,
        409 => ErrorKind::Conflict,
        422 if body.contains("sha") => ErrorKind::Conflict,
        _ => ErrorKind::Other,
    }
}

pub(crate) fn github_message(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_else(|| body.chars().take(200).collect())
}

// ---------- Device flow ----------

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PollResult {
    Pending,
    SlowDown { interval: u64 },
    Success { login: String },
    Denied,
    Expired,
    Error { message: String },
}

/// What the token endpoint said, before any token is stored.
#[derive(Debug, PartialEq)]
pub enum PollResponse {
    Token(String),
    Status(PollResult),
}

/// Interpret a response from `POST /login/oauth/access_token` during device flow.
pub fn interpret_poll(body: &Value) -> PollResponse {
    if let Some(t) = body.get("access_token").and_then(Value::as_str) {
        return PollResponse::Token(t.to_owned());
    }
    let status = match body.get("error").and_then(Value::as_str) {
        Some("authorization_pending") => PollResult::Pending,
        Some("slow_down") => PollResult::SlowDown { interval: body.get("interval").and_then(Value::as_u64).unwrap_or(10) },
        Some("access_denied") => PollResult::Denied,
        Some("expired_token") => PollResult::Expired,
        Some("device_flow_disabled") => PollResult::Error {
            message: "Device flow is not enabled for this GitHub OAuth app (Settings ▸ Developer settings ▸ OAuth Apps ▸ Enable Device Flow).".into(),
        },
        Some("incorrect_client_credentials") => PollResult::Error { message: "The GitHub client ID is not valid.".into() },
        Some(other) => PollResult::Error {
            message: body.get("error_description").and_then(Value::as_str).unwrap_or(other).to_owned(),
        },
        None => PollResult::Error { message: "Unexpected response from GitHub.".into() },
    };
    PollResponse::Status(status)
}

pub(crate) fn http() -> GhResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| GhError::new(ErrorKind::Other, e.to_string()))
}

async fn post_form(url: &str, form: &[(&str, &str)]) -> GhResult<Value> {
    let res = http()?
        .post(url)
        .header("Accept", "application/json")
        .form(form)
        .send()
        .await
        .map_err(|e| GhError::new(ErrorKind::Network, format!("Could not reach GitHub: {e}")))?;
    let status = res.status();
    let body = res.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(GhError::new(classify_status(status.as_u16(), &body), github_message(&body)));
    }
    serde_json::from_str(&body).map_err(|_| GhError::new(ErrorKind::Other, "Unexpected response from GitHub."))
}

#[tauri::command]
pub async fn gh_device_start(client_id: String) -> GhResult<DeviceCode> {
    let v = post_form("https://github.com/login/device/code", &[("client_id", &client_id), ("scope", SCOPE)]).await?;
    if let Some(err) = v.get("error").and_then(Value::as_str) {
        let msg = match err {
            "device_flow_disabled" => "Device flow is not enabled for this GitHub OAuth app.".to_owned(),
            _ => v.get("error_description").and_then(Value::as_str).unwrap_or(err).to_owned(),
        };
        return Err(GhError::new(ErrorKind::Other, msg));
    }
    serde_json::from_value(v).map_err(|_| GhError::new(ErrorKind::Other, "GitHub returned an unexpected device code response. Check the client ID."))
}

#[tauri::command]
pub async fn gh_device_poll(client_id: String, device_code: String) -> GhResult<PollResult> {
    let v = post_form(
        "https://github.com/login/oauth/access_token",
        &[("client_id", &client_id), ("device_code", &device_code), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")],
    )
    .await?;
    match interpret_poll(&v) {
        PollResponse::Status(s) => Ok(s),
        PollResponse::Token(t) => {
            let token = Token::new(t);
            let user = Api { token: token.clone() }.user().await?;
            keychain::store(&token).map_err(|e| GhError::new(ErrorKind::Other, e))?;
            Ok(PollResult::Success { login: user.login })
        }
    }
}

// ---------- REST API ----------

#[derive(Debug, Serialize, Deserialize)]
pub struct User {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Repo {
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub default_branch: String,
    pub private: bool,
}

#[derive(Debug, Serialize)]
pub struct RemoteFile {
    pub sha: String,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub struct PutResult {
    pub sha: String,
    pub commit_sha: String,
    pub commit_url: String,
}

pub(crate) struct Api {
    pub(crate) token: Token,
}

/// Percent-encode a path segment (keeps `/` between segments).
pub fn encode_path(path: &str) -> String {
    path.split('/')
        .map(|seg| {
            seg.bytes()
                .map(|b| match b {
                    b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
                    _ => format!("%{b:02X}"),
                })
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("/")
}

/// Decode the base64 `content` GitHub returns (wrapped at 60 columns with newlines).
pub fn decode_content(b64: &str) -> GhResult<String> {
    let clean: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = B64.decode(clean).map_err(|_| GhError::new(ErrorKind::Other, "GitHub returned invalid base64 content."))?;
    String::from_utf8(bytes).map_err(|_| GhError::new(ErrorKind::Other, "The file is not UTF-8 text."))
}

impl Api {
    #[cfg(test)]
    pub(crate) fn with_token(token: Token) -> Self {
        Api { token }
    }

    pub(crate) fn signed_in() -> GhResult<Self> {
        match keychain::load().map_err(|e| GhError::new(ErrorKind::Other, e))? {
            Some(token) => Ok(Api { token }),
            None => Err(GhError::new(ErrorKind::Auth, "Not signed in to GitHub.")),
        }
    }

    async fn send(&self, method: Method, path: &str, body: Option<Value>) -> GhResult<(StatusCode, String)> {
        let mut req = http()?
            .request(method, format!("{API}{path}"))
            .bearer_auth(self.token.expose())
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28");
        if let Some(b) = body {
            req = req.json(&b);
        }
        let res = req.send().await.map_err(|e| GhError::new(ErrorKind::Network, format!("Could not reach GitHub: {e}")))?;
        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        Ok((status, text))
    }

    pub(crate) async fn json(&self, method: Method, path: &str, body: Option<Value>) -> GhResult<Value> {
        let (status, text) = self.send(method, path, body).await?;
        if !status.is_success() {
            return Err(GhError::new(classify_status(status.as_u16(), &text), github_message(&text)));
        }
        serde_json::from_str(&text).map_err(|_| GhError::new(ErrorKind::Other, "Unexpected response from GitHub."))
    }

    async fn user(&self) -> GhResult<User> {
        let v = self.json(Method::GET, "/user", None).await?;
        serde_json::from_value(v).map_err(|_| GhError::new(ErrorKind::Other, "Unexpected user response."))
    }
}

fn str_field(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_owned()
}

/// Signed-in user, or None. A revoked token is removed from the keychain.
#[tauri::command]
pub async fn gh_status() -> GhResult<Option<User>> {
    let api = match Api::signed_in() {
        Ok(a) => a,
        Err(e) if e.kind == ErrorKind::Auth => return Ok(None),
        Err(e) => return Err(e),
    };
    match api.user().await {
        Ok(u) => Ok(Some(u)),
        Err(e) if e.kind == ErrorKind::Auth => {
            let _ = keychain::clear();
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub fn gh_logout() -> GhResult<()> {
    keychain::clear().map_err(|e| GhError::new(ErrorKind::Other, e))
}

#[tauri::command]
pub async fn gh_list_repos() -> GhResult<Vec<Repo>> {
    let api = Api::signed_in()?;
    let mut out = Vec::new();
    for page in 1..=5 {
        let v = api
            .json(Method::GET, &format!("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member&page={page}"), None)
            .await?;
        let items = v.as_array().cloned().unwrap_or_default();
        let n = items.len();
        for r in items {
            out.push(Repo {
                owner: r.get("owner").map(|o| str_field(o, "login")).unwrap_or_default(),
                name: str_field(&r, "name"),
                full_name: str_field(&r, "full_name"),
                default_branch: str_field(&r, "default_branch"),
                private: r.get("private").and_then(Value::as_bool).unwrap_or(false),
            });
        }
        if n < 100 {
            break;
        }
    }
    Ok(out)
}

/// Paths of all `.slidr` files on a branch.
#[tauri::command]
pub async fn gh_find_decks(owner: String, repo: String, branch: String) -> GhResult<Vec<String>> {
    let api = Api::signed_in()?;
    let v = api
        .json(Method::GET, &format!("/repos/{}/{}/git/trees/{}?recursive=1", encode_path(&owner), encode_path(&repo), encode_path(&branch)), None)
        .await;
    let v = match v {
        Ok(v) => v,
        // Empty repositories have no tree yet.
        Err(e) if e.kind == ErrorKind::NotFound || e.message.contains("empty") => return Ok(vec![]),
        Err(e) => return Err(e),
    };
    Ok(deck_paths(&v))
}

pub fn deck_paths(tree: &Value) -> Vec<String> {
    let mut paths: Vec<String> = tree
        .get("tree")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter(|i| i.get("type").and_then(Value::as_str) == Some("blob"))
                .filter_map(|i| i.get("path").and_then(Value::as_str))
                .filter(|p| p.to_lowercase().ends_with(".slidr"))
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    paths.sort();
    paths
}

/// Current version of a file on a branch, or None if it doesn't exist.
#[tauri::command]
pub async fn gh_get_file(owner: String, repo: String, branch: String, path: String) -> GhResult<Option<RemoteFile>> {
    get_file(&Api::signed_in()?, &owner, &repo, &branch, &path).await
}

pub(crate) async fn get_file(api: &Api, owner: &str, repo: &str, branch: &str, path: &str) -> GhResult<Option<RemoteFile>> {
    let meta = api
        .json(
            Method::GET,
            &format!("/repos/{}/{}/contents/{}?ref={}", encode_path(owner), encode_path(repo), encode_path(path), encode_path(branch)),
            None,
        )
        .await;
    let meta = match meta {
        Ok(m) => m,
        Err(e) if e.kind == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    if meta.is_array() {
        return Err(GhError::new(ErrorKind::Other, format!("{path} is a folder, not a show.")));
    }
    let sha = str_field(&meta, "sha");
    let inline = str_field(&meta, "content");
    let content = if str_field(&meta, "encoding") == "base64" && !inline.is_empty() {
        decode_content(&inline)?
    } else {
        // Files over 1 MB come without inline content: fetch the blob (up to 100 MB).
        let blob = api.json(Method::GET, &format!("/repos/{}/{}/git/blobs/{}", encode_path(owner), encode_path(repo), sha), None).await?;
        decode_content(&str_field(&blob, "content"))?
    };
    Ok(Some(RemoteFile { sha, content }))
}

/// Create or update a file as one commit. `sha` must be the file's current blob sha when it
/// exists; GitHub rejects the write (→ `conflict`) if the file changed since.
#[tauri::command]
pub async fn gh_put_file(
    owner: String,
    repo: String,
    branch: String,
    path: String,
    message: String,
    content: String,
    sha: Option<String>,
) -> GhResult<PutResult> {
    put_file(&Api::signed_in()?, &owner, &repo, &branch, &path, &message, &content, sha).await
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn put_file(api: &Api, owner: &str, repo: &str, branch: &str, path: &str, message: &str, content: &str, sha: Option<String>) -> GhResult<PutResult> {
    let mut body = json!({ "message": message, "content": B64.encode(content.as_bytes()), "branch": branch });
    if let Some(s) = sha {
        body["sha"] = json!(s);
    }
    let v = api
        .json(Method::PUT, &format!("/repos/{}/{}/contents/{}", encode_path(owner), encode_path(repo), encode_path(path)), Some(body))
        .await?;
    Ok(PutResult {
        sha: v.get("content").map(|c| str_field(c, "sha")).unwrap_or_default(),
        commit_sha: v.get("commit").map(|c| str_field(c, "sha")).unwrap_or_default(),
        commit_url: v.get("commit").map(|c| str_field(c, "html_url")).unwrap_or_default(),
    })
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct CommitFile {
    pub path: String,
    /// Text content; None deletes the path.
    pub content: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CommitResult {
    pub commit_sha: String,
    pub commit_url: String,
}

/// Commit several text files (and deletions) to a branch in one commit with the Git Data API.
/// When `expected_head` is given and the branch has moved, fails with `conflict`.
#[tauri::command]
pub async fn gh_commit(
    owner: String,
    repo: String,
    branch: String,
    message: String,
    files: Vec<CommitFile>,
    expected_head: Option<String>,
) -> GhResult<CommitResult> {
    commit(&Api::signed_in()?, &owner, &repo, &branch, &message, &files, expected_head).await
}

pub(crate) async fn commit(api: &Api, owner: &str, repo: &str, branch: &str, message: &str, files: &[CommitFile], expected_head: Option<String>) -> GhResult<CommitResult> {
    let base = format!("/repos/{}/{}", encode_path(owner), encode_path(repo));
    let head = match api.json(Method::GET, &format!("{base}/git/ref/heads/{}", encode_path(branch)), None).await {
        Ok(r) => Some(r.get("object").map(|o| str_field(o, "sha")).unwrap_or_default()),
        Err(e) if e.kind == ErrorKind::NotFound || e.kind == ErrorKind::Conflict || e.message.to_lowercase().contains("empty") => None,
        Err(e) => return Err(e),
    };
    let head = match head {
        Some(h) => h,
        None => {
            // Empty repository (or new branch on an empty repo): the Git Data API needs a first
            // commit, so create one with the Contents API.
            let first = files.iter().find(|f| f.content.is_some()).ok_or_else(|| GhError::new(ErrorKind::Other, "Nothing to commit."))?;
            let put = put_file(api, owner, repo, branch, &first.path, message, first.content.as_deref().unwrap_or_default(), None).await?;
            put.commit_sha
        }
    };
    if let Some(expected) = expected_head.filter(|e| !e.is_empty()) {
        if expected != head {
            return Err(GhError::new(ErrorKind::Conflict, "The branch changed on GitHub since you last synced."));
        }
    }
    let commit = api.json(Method::GET, &format!("{base}/git/commits/{head}"), None).await?;
    let base_tree = commit.get("tree").map(|t| str_field(t, "sha")).unwrap_or_default();
    let entries: Vec<Value> = files
        .iter()
        .map(|f| match &f.content {
            Some(c) => json!({ "path": f.path, "mode": "100644", "type": "blob", "content": c }),
            None => json!({ "path": f.path, "mode": "100644", "type": "blob", "sha": Value::Null }),
        })
        .collect();
    let tree = api.json(Method::POST, &format!("{base}/git/trees"), Some(json!({ "base_tree": base_tree, "tree": entries }))).await?;
    let new_commit = api
        .json(Method::POST, &format!("{base}/git/commits"), Some(json!({ "message": message, "tree": str_field(&tree, "sha"), "parents": [head] })))
        .await?;
    let sha = str_field(&new_commit, "sha");
    api.json(Method::PATCH, &format!("{base}/git/refs/heads/{}", encode_path(branch)), Some(json!({ "sha": sha, "force": false })))
        .await
        .map_err(|e| if e.kind == ErrorKind::Other && e.message.contains("fast forward") { GhError::new(ErrorKind::Conflict, "The branch changed on GitHub while pushing.") } else { e })?;
    Ok(CommitResult { commit_url: str_field(&new_commit, "html_url"), commit_sha: sha })
}

/// Current commit sha of a branch (None for an empty repository or missing branch).
#[tauri::command]
pub async fn gh_branch_head(owner: String, repo: String, branch: String) -> GhResult<Option<String>> {
    let api = Api::signed_in()?;
    match api.json(Method::GET, &format!("/repos/{}/{}/git/ref/heads/{}", encode_path(&owner), encode_path(&repo), encode_path(&branch)), None).await {
        Ok(r) => Ok(r.get("object").map(|o| str_field(o, "sha"))),
        Err(e) if e.kind == ErrorKind::NotFound || e.kind == ErrorKind::Conflict => Ok(None),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interprets_device_flow_responses() {
        assert_eq!(interpret_poll(&json!({"error": "authorization_pending"})), PollResponse::Status(PollResult::Pending));
        assert_eq!(interpret_poll(&json!({"error": "slow_down", "interval": 15})), PollResponse::Status(PollResult::SlowDown { interval: 15 }));
        assert_eq!(interpret_poll(&json!({"error": "access_denied"})), PollResponse::Status(PollResult::Denied));
        assert_eq!(interpret_poll(&json!({"error": "expired_token"})), PollResponse::Status(PollResult::Expired));
        assert_eq!(interpret_poll(&json!({"access_token": "abc", "token_type": "bearer"})), PollResponse::Token("abc".into()));
        assert!(matches!(interpret_poll(&json!({"error": "device_flow_disabled"})), PollResponse::Status(PollResult::Error { .. })));
    }

    #[test]
    fn poll_results_serialize_without_tokens() {
        let s = serde_json::to_string(&PollResult::Success { login: "octocat".into() }).unwrap();
        assert_eq!(s, r#"{"status":"success","login":"octocat"}"#);
    }

    #[test]
    fn classifies_http_errors() {
        assert_eq!(classify_status(401, ""), ErrorKind::Auth);
        assert_eq!(classify_status(404, ""), ErrorKind::NotFound);
        assert_eq!(classify_status(409, ""), ErrorKind::Conflict);
        assert_eq!(classify_status(422, r#"{"message":"sha does not match"}"#), ErrorKind::Conflict);
        assert_eq!(classify_status(422, r#"{"message":"Invalid request"}"#), ErrorKind::Other);
        assert_eq!(classify_status(403, "API rate limit exceeded"), ErrorKind::Other);
    }

    #[test]
    fn decodes_wrapped_base64() {
        assert_eq!(decode_content("eyJm\nb3Jt\nYXQi\nOjF9\n").unwrap(), r#"{"format":1}"#);
        assert!(decode_content("!!!").is_err());
    }

    #[test]
    fn encodes_paths() {
        assert_eq!(encode_path("decks/my talk.slidr"), "decks/my%20talk.slidr");
        assert_eq!(encode_path("feature/x"), "feature/x");
        assert_eq!(encode_path("é"), "%C3%A9");
    }

    #[test]
    fn finds_deck_paths_in_tree() {
        let tree = json!({"tree": [
            {"path": "README.md", "type": "blob"},
            {"path": "decks", "type": "tree"},
            {"path": "decks/b.slidr", "type": "blob"},
            {"path": "a.SLIDR", "type": "blob"}
        ]});
        assert_eq!(deck_paths(&tree), vec!["a.SLIDR".to_string(), "decks/b.slidr".to_string()]);
    }
}
