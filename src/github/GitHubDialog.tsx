/** GitHub: sign in (device flow), link the show to a repo, push/pull, open a show from a repo. */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { isTauri } from "../platform";
import { useApp } from "../state/store";
import { getSetting, setSetting } from "../io/settings";
import { errorDialog } from "../io/dialogs";
import { suggestedFileName } from "../model/format";
import type { GithubLink } from "../model/project";
import { gh, type DeviceCode, type GhRepo, type GhUser } from "./api";
import { openFromGitHub, pullShow, pushShow, useSync } from "./actions";
import { normalizeRepoPath } from "./sync";

export const useGitHubDialog = create<{ open: boolean }>()(() => ({ open: false }));

async function openUrl(url: string) {
  const { openUrl: open } = await import("@tauri-apps/plugin-opener");
  await open(url);
}

function SignIn({ onDone }: { onDone: (u: GhUser) => void }) {
  const [clientId, setClientId] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [msg, setMsg] = useState("");
  const cancelled = useRef(false);

  useEffect(() => {
    void (async () => setClientId((await gh.builtinClientId()) || (await getSetting("githubClientId")) || ""))();
    return () => {
      cancelled.current = true;
    };
  }, []);

  const start = async (id: string) => {
    setMsg("");
    try {
      const c = await gh.deviceStart(id);
      setCode(c);
      await openUrl(c.verification_uri);
      let interval = c.interval;
      const deadline = Date.now() + c.expires_in * 1000;
      while (!cancelled.current && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval * 1000));
        const r = await gh.devicePoll(id, c.device_code);
        if (r.status === "pending") continue;
        if (r.status === "slow_down") interval = r.interval;
        else if (r.status === "success") {
          const u = await gh.status();
          if (u) onDone(u);
          return;
        } else {
          setCode(null);
          setMsg(r.status === "denied" ? "Sign-in was cancelled on GitHub." : r.status === "expired" ? "The code expired. Try again." : r.message);
          return;
        }
      }
    } catch (e) {
      setCode(null);
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  if (clientId === null) return <p className="muted">Checking…</p>;
  if (code)
    return (
      <div className="signin">
        <p>Enter this code on GitHub:</p>
        <div className="user-code" data-testid="user-code">
          {code.user_code}
        </div>
        <div className="row">
          <button type="button" onClick={() => void navigator.clipboard.writeText(code.user_code)}>
            Copy code
          </button>
          <button type="button" onClick={() => void openUrl(code.verification_uri)}>
            Open GitHub
          </button>
        </div>
        <p className="muted small">Waiting for you to approve Slidr…</p>
      </div>
    );
  return (
    <div className="signin">
      <p className="muted">Sign in to save shows to a repository and open them on other computers. Media is stored with Git LFS.</p>
      {!clientId && (
        <label className="field">
          <span>OAuth client ID</span>
          <input value={custom} onChange={(e) => setCustom(e.currentTarget.value.trim())} placeholder="Ov23li…" />
        </label>
      )}
      {msg && <p className="error small">{msg}</p>}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!clientId && !custom}
          onClick={() => {
            const id = clientId || custom;
            if (!clientId) void setSetting("githubClientId", custom);
            void start(id);
          }}
        >
          Sign in with GitHub
        </button>
      </div>
    </div>
  );
}

function RepoPicker(props: { repos: GhRepo[]; value: GhRepo | null; onChange: (r: GhRepo | null) => void }) {
  return (
    <select value={props.value?.full_name ?? ""} onChange={(e) => props.onChange(props.repos.find((r) => r.full_name === e.currentTarget.value) ?? null)}>
      <option value="">Choose a repository…</option>
      {props.repos.map((r) => (
        <option key={r.full_name} value={r.full_name}>
          {r.full_name}
          {r.private ? " (private)" : ""}
        </option>
      ))}
    </select>
  );
}

function Linked({ link }: { link: GithubLink }) {
  const busy = useSync((s) => s.busy);
  const [message, setMessage] = useState("");
  const update = useApp((s) => s.update);
  const run = (f: () => Promise<unknown>) => void f().catch((e: unknown) => errorDialog(e instanceof Error ? e.message : String(e)));
  return (
    <section className="panel-section">
      <h3>This show</h3>
      <p>
        <button type="button" className="link" onClick={() => void openUrl(`https://github.com/${link.owner}/${link.repo}/blob/${encodeURIComponent(link.branch)}/${link.path}`)}>
          {link.owner}/{link.repo}
        </button>{" "}
        <span className="muted">
          · {link.branch} · {link.path}
        </span>
      </p>
      <input placeholder="Commit message (optional)" value={message} onChange={(e) => setMessage(e.currentTarget.value)} disabled={!!busy} />
      <div className="row">
        <button type="button" className="primary" disabled={!!busy} onClick={() => run(() => pushShow(link, message).then((ok) => ok && setMessage("")))}>
          Push
        </button>
        <button type="button" disabled={!!busy} onClick={() => run(() => pullShow(link))}>
          Pull
        </button>
        <div className="spacer" />
        <button
          type="button"
          disabled={!!busy}
          onClick={() =>
            update((d) => {
              delete d.github;
            })
          }
        >
          Unlink
        </button>
      </div>
    </section>
  );
}

function LinkNew({ repos }: { repos: GhRepo[] }) {
  const project = useApp((s) => s.project);
  const busy = useSync((s) => s.busy);
  const [repo, setRepo] = useState<GhRepo | null>(null);
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState(() => suggestedFileName(project.name));
  const go = () => {
    if (!repo) return;
    const link: GithubLink = { owner: repo.owner, repo: repo.name, branch: branch.trim() || repo.default_branch, path: normalizeRepoPath(path) };
    void pushShow(link).catch((e: unknown) => errorDialog(e instanceof Error ? e.message : String(e)));
  };
  return (
    <section className="panel-section">
      <h3>Save this show to GitHub</h3>
      <RepoPicker repos={repos} value={repo} onChange={(r) => (setRepo(r), setBranch(r?.default_branch ?? ""))} />
      <div className="row nowrap">
        <input aria-label="Branch" value={branch} placeholder="branch" onChange={(e) => setBranch(e.currentTarget.value)} style={{ width: 120 }} />
        <input aria-label="Path in repository" value={path} onChange={(e) => setPath(e.currentTarget.value)} style={{ flex: 1 }} />
      </div>
      <div className="row">
        <button type="button" className="primary" disabled={!repo || !project.items.length || !!busy} onClick={go}>
          Push to GitHub
        </button>
      </div>
    </section>
  );
}

function OpenFromRepo({ repos }: { repos: GhRepo[] }) {
  const busy = useSync((s) => s.busy);
  const [repo, setRepo] = useState<GhRepo | null>(null);
  const [shows, setShows] = useState<string[] | null>(null);
  const [show, setShow] = useState("");
  useEffect(() => {
    setShows(null);
    setShow("");
    if (!repo) return;
    void gh
      .findDecks(repo.owner, repo.name, repo.default_branch)
      .then((s) => {
        setShows(s);
        setShow(s[0] ?? "");
      })
      .catch(() => setShows([]));
  }, [repo]);
  return (
    <section className="panel-section">
      <h3>Open a show from GitHub</h3>
      <RepoPicker repos={repos} value={repo} onChange={setRepo} />
      {repo && shows === null && <p className="muted small">Looking for shows…</p>}
      {shows && !shows.length && <p className="muted small">No .slidr files on {repo?.default_branch}.</p>}
      {shows && shows.length > 0 && (
        <select value={show} onChange={(e) => setShow(e.currentTarget.value)}>
          {shows.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      )}
      <div className="row">
        <button
          type="button"
          disabled={!repo || !show || !!busy}
          onClick={() =>
            void openFromGitHub({ owner: repo!.owner, repo: repo!.name, branch: repo!.default_branch, path: show })
              .then(() => useGitHubDialog.setState({ open: false }))
              .catch((e: unknown) => errorDialog(e instanceof Error ? e.message : String(e)))
          }
        >
          Choose a folder and open…
        </button>
      </div>
    </section>
  );
}

export function GitHubDialog() {
  const open = useGitHubDialog((s) => s.open);
  const link = useApp((s) => s.project.github);
  const busy = useSync((s) => s.busy);
  const [user, setUser] = useState<GhUser | null | "loading">("loading");
  const [repos, setRepos] = useState<GhRepo[]>([]);

  useEffect(() => {
    if (!open || !isTauri) return;
    setUser("loading");
    void gh
      .status()
      .then(setUser)
      .catch(() => setUser(null));
  }, [open]);
  useEffect(() => {
    if (user && user !== "loading") void gh.listRepos().then(setRepos).catch(() => setRepos([]));
  }, [user]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !useSync.getState().busy && useGitHubDialog.setState({ open: false });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const close = () => !busy && useGitHubDialog.setState({ open: false });
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-label="GitHub">
        <div className="row nowrap">
          <h2>GitHub</h2>
          <div className="spacer" />
          {user && user !== "loading" && (
            <>
              {user.avatar_url && <img className="avatar" src={user.avatar_url} alt="" />}
              <span className="small">{user.login}</span>
              <button
                type="button"
                className="link"
                disabled={!!busy}
                onClick={() =>
                  void gh.logout().then(() => {
                    setUser(null);
                    setRepos([]);
                  })
                }
              >
                Sign out
              </button>
            </>
          )}
        </div>
        {!isTauri ? (
          <p className="muted">GitHub sync needs the desktop app.</p>
        ) : user === "loading" ? (
          <p className="muted">Checking sign-in…</p>
        ) : !user ? (
          <SignIn onDone={setUser} />
        ) : (
          <>
            {link ? <Linked link={link} /> : <LinkNew repos={repos} />}
            <OpenFromRepo repos={repos} />
          </>
        )}
        {busy && (
          <div className="progress-block">
            <div className="progress">
              <span style={{ width: busy.fraction === null ? "100%" : `${Math.round(busy.fraction * 100)}%`, opacity: busy.fraction === null ? 0.4 : 1 }} />
            </div>
            <p className="small muted">{busy.label}</p>
          </div>
        )}
        <div className="row modal-actions">
          <button type="button" onClick={close} disabled={!!busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
