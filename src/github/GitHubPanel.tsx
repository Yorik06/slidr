import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "../platform";
import { getSetting, setSetting } from "../io/settings";
import { confirmDiscard } from "../io/files";
import { suggestedFileName } from "../model/format";
import { selectIsDirty, useEditor } from "../state/store";
import { setStatus } from "../state/status";
import { GhError, gh, type DeviceCode, type GhRepo, type GhUser } from "./api";
import { forcePush, linkDeck, openFromGitHub, pull, push, takeRemote, unlinkDeck } from "./actions";
import { normalizeRepoPath } from "./sync";

function errText(e: unknown): string {
  if (e instanceof GhError && e.kind === "auth") return "Your GitHub session has expired. Please sign in again.";
  return e instanceof Error ? e.message : String(e);
}

async function openUrl(url: string) {
  const { openUrl: open } = await import("@tauri-apps/plugin-opener");
  await open(url);
}

function SignIn({ onSignedIn }: { onSignedIn: (login: string) => void }) {
  const [clientId, setClientId] = useState("");
  const [builtin, setBuiltin] = useState<string | null>(null);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => {
    void gh.builtinClientId().then(setBuiltin);
    void getSetting("githubClientId").then(setClientId);
    return () => {
      cancelled.current = true;
    };
  }, []);

  const effectiveId = (builtin ?? "") || clientId.trim();

  const start = async () => {
    setError("");
    setBusy(true);
    cancelled.current = false;
    try {
      if (!builtin) await setSetting("githubClientId", clientId.trim());
      const dc = await gh.deviceStart(effectiveId);
      setCode(dc);
      await openUrl(dc.verification_uri);
      let interval = Math.max(dc.interval, 5) * 1000;
      const deadline = Date.now() + dc.expires_in * 1000;
      while (!cancelled.current && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval));
        if (cancelled.current) return;
        const r = await gh.devicePoll(effectiveId, dc.device_code);
        if (r.status === "pending") continue;
        if (r.status === "slow_down") {
          interval = (r.interval + 1) * 1000;
          continue;
        }
        if (r.status === "success") return onSignedIn(r.login);
        if (r.status === "denied") throw new Error("Sign-in was cancelled on GitHub.");
        if (r.status === "expired") throw new Error("The code expired. Please try again.");
        throw new Error(r.message);
      }
      if (!cancelled.current) throw new Error("The code expired. Please try again.");
    } catch (e) {
      setError(errText(e));
      setCode(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gh-section">
      <p>Sign in to pull, commit and push decks to your repositories. Slidr uses GitHub's device sign-in, keeps the token in your system keychain, and never sees your password.</p>
      {!builtin && (
        <label className="field">
          <span>
            GitHub OAuth App client ID (
            <button className="link" onClick={() => void openUrl("https://github.com/settings/applications/new")}>
              create one
            </button>{" "}
            with “Enable Device Flow” checked)
          </span>
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Ov23li…" spellCheck={false} />
        </label>
      )}
      {code ? (
        <div className="gh-device">
          <p>Enter this code on GitHub (the page opened in your browser):</p>
          <div className="code">{code.user_code}</div>
          <div className="modal-actions">
            <button onClick={() => void navigator.clipboard.writeText(code.user_code)}>Copy code</button>
            <button onClick={() => void openUrl(code.verification_uri)}>Open GitHub</button>
            <button
              onClick={() => {
                cancelled.current = true;
                setCode(null);
              }}
            >
              Cancel
            </button>
          </div>
          <p className="muted">Waiting for you to authorize Slidr…</p>
        </div>
      ) : (
        <button className="primary" disabled={busy || !effectiveId} onClick={() => void start()}>
          Sign in with GitHub
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function RepoPicker({ repos, value, onChange }: { repos: GhRepo[]; value: string; onChange: (r: GhRepo | undefined) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(repos.find((r) => r.full_name === e.target.value))}>
      <option value="">Choose a repository…</option>
      {repos.map((r) => (
        <option key={r.full_name} value={r.full_name}>
          {r.full_name}
          {r.private ? " 🔒" : ""}
        </option>
      ))}
    </select>
  );
}

interface Conflict {
  remoteSha: string;
  remoteText: string;
  message: string;
}

function ConflictDialog({ c, onDone }: { c: Conflict; onDone: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      onDone(await fn());
    } catch (e) {
      onDone(errText(e));
    }
  };
  return (
    <div className="modal-backdrop" style={{ zIndex: 200 }}>
      <div className="modal" role="alertdialog" aria-label="Sync conflict">
        <h2>The deck changed on GitHub and here</h2>
        <p>Someone pushed a newer version of this file since your last sync, and you have local changes too. Choose which version to keep:</p>
        <ul>
          <li>
            <b>Keep mine</b> — overwrite the GitHub version with your deck (a new commit).
          </li>
          <li>
            <b>Keep theirs</b> — replace your deck with the GitHub version. You can still undo this with ⌘Z.
          </li>
        </ul>
        <div className="modal-actions">
          <button disabled={busy} onClick={() => onDone("Sync cancelled")}>
            Cancel
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await takeRemote(c.remoteSha, c.remoteText);
                return "Replaced your deck with the GitHub version";
              })
            }
          >
            Keep theirs
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await forcePush(c.message, c.remoteSha);
                return "Pushed your version to GitHub";
              })
            }
          >
            Keep mine
          </button>
        </div>
      </div>
    </div>
  );
}

function LinkedDeck({ onConflict }: { onConflict: (c: Conflict) => void }) {
  const link = useEditor((s) => s.deck.github)!;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"" | "pull" | "push">("");
  const [info, setInfo] = useState("");

  const doPull = async () => {
    setBusy("pull");
    setInfo("");
    try {
      const r = await pull();
      if (r.kind === "conflict") onConflict({ remoteSha: r.remoteSha, remoteText: r.remoteText, message });
      else
        setInfo(
          { updated: "Pulled the latest version from GitHub.", upToDate: "Already up to date.", localAhead: "No new changes on GitHub. Your local edits are not pushed yet.", missing: "The file doesn't exist on GitHub yet — push to create it." }[r.kind],
        );
    } catch (e) {
      setInfo(errText(e));
    } finally {
      setBusy("");
    }
  };

  const doPush = async () => {
    setBusy("push");
    setInfo("");
    try {
      const r = await push(message);
      if (r.kind === "conflict") onConflict({ remoteSha: r.remoteSha, remoteText: r.remoteText, message });
      else if (r.kind === "upToDate") setInfo("Nothing to push: GitHub already has this version.");
      else {
        setMessage("");
        setInfo(r.created ? "Created the deck on GitHub." : "Committed and pushed.");
        setStatus("Pushed to GitHub");
      }
    } catch (e) {
      setInfo(errText(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="gh-section">
      <h3>This deck</h3>
      <p>
        Connected to <b>{link.owner}/{link.repo}</b> on branch <b>{link.branch}</b> at <code>{link.path}</code>
      </p>
      <div className="modal-actions" style={{ justifyContent: "flex-start" }}>
        <button disabled={!!busy} onClick={() => void doPull()}>
          {busy === "pull" ? "Pulling…" : "⬇ Pull"}
        </button>
        <button className="link" onClick={() => void openUrl(`https://github.com/${link.owner}/${link.repo}/blob/${encodeURIComponent(link.branch)}/${link.path}`)}>
          View on GitHub
        </button>
        <button className="link" onClick={unlinkDeck}>
          Disconnect
        </button>
      </div>
      <label className="field">
        <span>Commit message</span>
        <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your changes" onKeyDown={(e) => e.stopPropagation()} />
      </label>
      <button className="primary" disabled={!!busy} onClick={() => void doPush()}>
        {busy === "push" ? "Pushing…" : "⬆ Commit & Push"}
      </button>
      {info && <p className="muted">{info}</p>}
    </section>
  );
}

function ConnectDeck({ repos }: { repos: GhRepo[] }) {
  const title = useEditor((s) => s.deck.meta.title);
  const [repo, setRepo] = useState<GhRepo | undefined>();
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState(() => `decks/${suggestedFileName(title)}`);
  return (
    <section className="gh-section">
      <h3>Connect this deck to a repository</h3>
      <RepoPicker
        repos={repos}
        value={repo?.full_name ?? ""}
        onChange={(r) => {
          setRepo(r);
          setBranch(r?.default_branch ?? "");
        }}
      />
      <div className="row">
        <label className="field" style={{ flex: 1 }}>
          <span>Branch</span>
          <input value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
        <label className="field" style={{ flex: 2 }}>
          <span>Path in repository</span>
          <input value={path} onChange={(e) => setPath(e.target.value)} />
        </label>
      </div>
      <button disabled={!repo || !branch.trim()} onClick={() => repo && linkDeck({ owner: repo.owner, repo: repo.name, branch: branch.trim(), path: normalizeRepoPath(path) })}>
        Connect
      </button>
    </section>
  );
}

function OpenFromRepo({ repos, onOpened }: { repos: GhRepo[]; onOpened: () => void }) {
  const [repo, setRepo] = useState<GhRepo | undefined>();
  const [decks, setDecks] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setDecks(null);
    setError("");
    if (!repo) return;
    gh.findDecks(repo.owner, repo.name, repo.default_branch).then(setDecks, (e: unknown) => setError(errText(e)));
  }, [repo]);
  return (
    <section className="gh-section">
      <h3>Open a deck from GitHub</h3>
      <RepoPicker repos={repos} value={repo?.full_name ?? ""} onChange={setRepo} />
      {repo && !decks && !error && <p className="muted">Looking for .slidr files…</p>}
      {decks && decks.length === 0 && <p className="muted">No .slidr files on {repo?.default_branch}.</p>}
      {decks && decks.length > 0 && (
        <ul className="list">
          {decks.map((p) => (
            <li
              key={p}
              onClick={() => {
                if (!repo) return;
                void (async () => {
                  if (!(await confirmDiscard("open a deck from GitHub"))) return;
                  try {
                    await openFromGitHub({ owner: repo.owner, repo: repo.name, branch: repo.default_branch, path: p });
                    setStatus(`Opened ${repo.full_name}/${p}`);
                    onOpened();
                  } catch (e) {
                    setError(errText(e));
                  }
                })();
              }}
            >
              <span>{p}</span>
              <span className="muted">Open</span>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

export function GitHubPanel({ onClose }: { onClose: () => void }) {
  const [user, setUser] = useState<GhUser | null | undefined>(undefined);
  const [repos, setRepos] = useState<GhRepo[]>([]);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const linked = useEditor((s) => !!s.deck.github);
  const dirty = useEditor(selectIsDirty);

  const refresh = useCallback(async () => {
    setError("");
    try {
      const u = await gh.status();
      setUser(u);
      if (u) setRepos(await gh.listRepos());
    } catch (e) {
      setUser(null);
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    if (isTauri) void refresh();
  }, [refresh]);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal gh-panel" role="dialog" aria-label="GitHub">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2>GitHub</h2>
          <button onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {!isTauri ? (
          <p>GitHub sync is available in the desktop app.</p>
        ) : user === undefined ? (
          <p className="muted">Checking sign-in…</p>
        ) : user === null ? (
          <SignIn onSignedIn={() => void refresh()} />
        ) : (
          <>
            <div className="row" style={{ alignItems: "center" }}>
              {user.avatar_url && <img src={user.avatar_url} alt="" width={28} height={28} style={{ borderRadius: 14 }} />}
              <span>
                Signed in as <b>{user.login}</b>
              </span>
              <button
                className="link"
                onClick={() =>
                  void gh.logout().then(() => {
                    setUser(null);
                    setRepos([]);
                  })
                }
              >
                Sign out
              </button>
            </div>
            {linked ? <LinkedDeck onConflict={setConflict} /> : <ConnectDeck repos={repos} />}
            {dirty && linked && <p className="muted small">You have unsaved local changes; they are included when you push.</p>}
            <OpenFromRepo repos={repos} onOpened={onClose} />
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      {conflict && (
        <ConflictDialog
          c={conflict}
          onDone={(msg) => {
            setConflict(null);
            setStatus(msg);
          }}
        />
      )}
    </div>
  );
}
