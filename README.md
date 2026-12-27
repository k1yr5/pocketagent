<div align="center">
  <img src="assets/banner.svg" alt="pocketagent — your coding agents in your pocket" width="100%">
  <h1>pocketagent</h1>
  <p><strong>Your agent is at the desk. You are on the couch.</strong></p>
  <p>One <code>pocketagent serve</code> on your PC. Scan a QR code. Control Claude Code, Codex, OpenCode, Gemini CLI or any CLI agent from your phone over LAN or Tailscale — with a live terminal stream, prompt input, session history, diff view and a big Stop button.</p>
  <p>
    <a href="#quickstart"><img src="https://img.shields.io/badge/node-20%2B-3c873a?style=flat-square&logo=node.js&logoColor=white" alt="Node 20+"></a>
    <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript strict">
    <img src="https://img.shields.io/badge/runtime%20deps-1%20(qrcode--terminal)-5eead4?style=flat-square" alt="One runtime dependency">
    <img src="https://img.shields.io/badge/tests-97%20passing-4ade80?style=flat-square" alt="Tests">
    <img src="https://img.shields.io/badge/PWA-installable-5a0fc8?style=flat-square" alt="Installable PWA">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>
  </p>
</div>

---

## The 30-second pitch

You started a refactor with Claude Code. It is halfway through the test suite. You want coffee, or you are already on the couch, or you are waiting for a build at a café. You do not want to open a laptop, configure an SSH client, or pipe your source code through yet another cloud dashboard.

**pocketagent** is a tiny, self-hosted web server that wraps your existing terminal agents:

- It **spawns the CLI agents you already use and pay for** — no API keys, no proxies, no vendor lock-in.
- It streams **stdout/stderr as ANSI-colored lines** into a chat-like mobile UI over Server-Sent Events.
- It accepts **prompts from your phone**, queues them sequentially per session, and lets you **stop the process tree** with one thumb.
- It shows a **diff tab**: real `git diff` inside a repo, a realistic mock diff for the built-in demo, or when you are outside a repo.
- It is an **installable PWA** with an offline shell and zero CDN: one embedded HTML file, a manifest, a service worker, and PNG icons generated in pure TypeScript (zlib + CRC32).
- It is **one runtime dependency** (`qrcode-terminal`), pure Node `http` + SSE + `crypto`, no native modules, no build toolchain beyond `tsc`.

```
┌────────────────────────────────────────────┐
│ >_ pocketagent            ● live  Install  │
├────────────────────────────────────────────┤
│ ←  fix login bug            ● working Stop │
│    claude · ~/app/auth · 9f3a1c2           │
│  [ Terminal ]   [ Diff ]                   │
│                                            │
│                     ┌────────────────────┐ │
│                     │ why does the login │ │
│                     │ test fail?         │ │
│                     └────────────────────┘ │
│ ┌────────────────────────────────────────┐ │
│ │ ⏺ Reading src/auth/session.ts          │ │
│ │ ⏺ Update(src/auth/session.ts)          │ │
│ │   - if (!token) return null;           │ │
│ │   + if (!token) throw new AuthError()  │ │
│ │ ⏺ Bash(npm test -- login)              │ │
│ │   ✓ 12 passed  (1.4s)                  │ │
│ └────────────────────────────────────────┘ │
│ ● Agent is working...                      │
│                                            │
├────────────────────────────────────────────┤
│ Message your agent…                [Send]  │
└────────────────────────────────────────────┘
```

## Why now

December 2026 is the moment terminal agents became the default way to ship code. The ecosystem snapshot this project was built against puts **dsh-Go at 75k stars, adding ~18.8k stars in a month**, and **t3code at ~9k stars a month**. (Star counts are as cited in the Dec 2026 snapshot; they move fast.)

That wave changed the bottleneck. The question is no longer *"which agent?"* — it is *"I have three of them running on my desktop and I am not at my desk."*

- Hosted agent dashboards want your repo and your keys.
- SSH-from-phone apps are a keyboard nightmare for long prompts and streaming output.
- Custom remote-control protocols need a relay, an account and a vendor.

pocketagent takes the boring, dependable path: **your PC is the server, your phone is the browser, the token is in the QR code, and the agent is the CLI already sitting on your PATH.** It rides the same "own your agent runtime" energy as dsh-Go and t3code, with none of their scope — it is the remote control in your pocket, not another agent.

## What you get

| | |
|---|---|
| **Session manager** | Create, prompt, stop, delete. Multiple concurrent sessions. Sequential FIFO prompt queue per session with queue positions. 2000-line ring buffer per session, full append-only log on disk. |
| **Real agents, real processes** | Spawns `claude`, `codex`, `opencode`, `gemini`, or any custom command. Writes prompts to stdin or substitutes `{prompt}` per run. Streams stdout and stderr separately. Tree-kills with `taskkill /T /F` on Windows and process groups (`SIGTERM` → `SIGKILL`) on POSIX. |
| **Built-in `sim` agent** | `--agent sim` (or `echo`) needs no API key or CLI. Streams a scripted coding session with ANSI color and delays, writes a realistic unified diff, and makes the whole product demo-able and testable offline. |
| **ANSI pipeline** | Keeps colors as sanitized HTML spans (16-color, 256-color, truecolor, bold, dim, italic, underline, strike, inverse) or strips ANSI entirely with `--strip-ansi` / per-session `stripAnsi: true`. |
| **Live stream** | Server-Sent Events with `id` on every line, replay via `Last-Event-ID` or `?since=`, state frames, heartbeats, and a `deleted` / `shutdown` event. |
| **Mobile PWA** | Dark, thumb-friendly UI. Session list, new-session sheet (agent, cwd, name), chat-like stream with right-aligned prompts and monospace agent blocks, working pulse, stop button, diff tab, queued-prompt tray, auto-reconnecting SSE, install-to-home-screen manifest, offline shell. |
| **Diff tab** | `git diff HEAD` (unstaged + staged) when the session cwd is a git repo; a mock diff otherwise. Sim sessions always show their mock diff artifact. |
| **Security defaults** | Random 192-bit token per `serve`, constant-time comparison, localhost binding by default, `--host` opt-in, per-IP rate limiting, CSP, no-referrer, HTML escaping, no CORS. |
| **CLI** | `pocketagent serve`, `pair`, `sessions`, `doctor`, `--help`, `--version`. `pair` reads the running server's state file and prints QR + URL + token again. |

## Quickstart

> pocketagent is installed from source today. Not on npm yet — `npm link` puts the `pocketagent` binary on your PATH globally.

```sh
git clone https://github.com/k1yr5/pocketagent.git && cd pocketagent
npm install
npm run build
npm link                 # optional; otherwise use `node dist/src/cli.js` everywhere below

pocketagent doctor       # checks Node, git, agent CLIs, network, port, state dir
pocketagent serve --agent sim
```

`serve` prints a QR code, a URL with `?token=…`, and the token. Open the URL on the PC or scan the QR with your phone. With the default localhost binding the QR is only reachable from the PC; to use your phone, pick one of these:

**Option A — LAN / Tailscale IP (one flag):**

```sh
pocketagent serve --host --agent claude
```

`--host` binds `0.0.0.0`. If a Tailscale interface (`100.64.0.0/10`) exists it is preferred for the QR code; otherwise your LAN IPv4 address is used. Plain HTTP: works as a mobile web app, but browsers do not allow service workers or "install PWA" on plain HTTP LAN origins.

**Option B — Tailscale Serve + `--public-url` (recommended: HTTPS, installable PWA):**

```sh
tailscale serve --bg 8787
pocketagent serve --public-url https://mybox.tailnet.ts.net --agent claude
```

The server stays on `127.0.0.1`, Tailscale terminates HTTPS for your tailnet, and the QR code points at your HTTPS URL. See [`examples/tailscale-serve.md`](examples/tailscale-serve.md) for firewall notes, systemd, and Funnel warnings.

Then:

- **Scan the QR** → the PWA opens, stores the token in `localStorage`, and strips `?token=` from the address bar.
- **Start a session** → pick an agent (or *Custom command*), confirm the working directory, tap *Start agent*.
- **Prompt** → type, hit Send. If the agent is busy the prompt queues; the tray above the composer shows what is waiting.
- **Stop** → kills the active prompt's process tree and clears the queue. A new prompt after Stop respawns/resumes the agent.
- **Diff** → real `git diff` in a repo; mock diff for `sim` or non-repo folders.
- **Pair another device** → `pocketagent pair` on the PC prints QR + URL + token from `.pocketagent/server.json` while the server is running.
- `pocketagent sessions --json` lists recorded sessions from disk (works even when the server is stopped).

No agent installed? Try a custom agent with the included examples:

```sh
pocketagent serve --agent "node examples/line-bot.mjs"                       # interactive, prompts on stdin
pocketagent serve --agent "node examples/oneshot-agent.mjs \"{prompt}\""     # one-shot, prompt as an argument
```

And a pure-curl API tour: [`examples/curl-walkthrough.sh`](examples/curl-walkthrough.sh).

## Agent compatibility

| Agent | Default invocation | Mode | Prompt delivery | Status & notes |
|---|---|---|---|---|
| `sim` / `echo` | built-in | scripted | n/a | **Fully verified in CI.** Streams 17 ANSI lines with delays and writes a mock diff. No key, no network. |
| `claude` | `claude -p --permission-mode acceptEdits` | one-shot | stdin + EOF | Needs Claude Code installed and authenticated. The process exits per prompt; the next prompt respawns it. Print mode has no TTY, so `acceptEdits` auto-approves file edits while other tools follow your settings/`--allowedTools` — override if you want stricter permissions. |
| `codex` | `codex exec --sandbox workspace-write --skip-git-repo-check -` | one-shot | stdin + EOF | Needs Codex CLI installed and authenticated. Writes are confined to the workspace sandbox; `--skip-git-repo-check` lets it run in folders that aren't git repos. (December 2026 Codex releases removed `--full-auto`; the custom spec in `extras/` shows the argv equivalent.) |
| `opencode` | `opencode run --auto {prompt}` | one-shot | `{prompt}` argv substitution | Needs OpenCode installed and configured. `--auto` lets it act unattended (everything not explicitly denied is auto-approved); drop it in a custom spec if you want read-only behavior. |
| `gemini` | `gemini --output-format text --approval-mode auto_edit --skip-trust -p {prompt}` | one-shot | `{prompt}` argv substitution | Needs Gemini CLI installed and authenticated. `auto_edit` allows file edits, shell commands stay blocked, and `--skip-trust` avoids the untrusted-folder exit in headless runs. |
| Custom, interactive | `--agent "my-agent --flag"` | persistent | prompt + newline on stdin | One long-lived child. A prompt counts as done after output goes quiet for `--idle-ms` (default 4000 ms), or when the process exits. Good for line-based wrappers. **Verified in CI with a fixture bot.** |
| Custom, one-shot | `--agent "my-agent --prompt \"{prompt}\""` | one-shot | `{prompt}` argv substitution | Fresh process per prompt; completion is exact (process exit). **Verified in CI.** |

**Honesty note:** CI runs the built-in `sim` agent and real child-process fixtures (interactive and one-shot). It does not install or call the vendor CLIs. Those CLIs change flags frequently; the table above is the default profile pocketagent ships and every one can be overridden with a custom command. Run `pocketagent doctor` to see which binaries are on your PATH, check `your-agent --help` if a flag has drifted, and see [`extras/README.md`](extras/README.md) + [`extras/agent-presets/`](extras/agent-presets/) for JSON presets and version-drift guidance.

### How prompt completion works

- **Sim agent:** each scripted line is emitted with a delay (`--sim-delay`, default 70 ms), then the job completes.
- **One-shot agents** (default profiles for `claude`, `codex`, `opencode`, `gemini`, and custom commands containing `{prompt}`): one child process per prompt. The job completes when the process exits; exit code `0` returns the session to `ready`, non-zero marks it `error`, logs the exit, and clears queued prompts.
- **Interactive custom agents:** one child process per session, prompts written as lines on stdin. After each output chunk the idle timer resets; when output is quiet for `--idle-ms`, the job completes and the next queued prompt is written to the same process. A long silent "thinking" pause longer than the idle window will look like completion — for vendor CLIs prefer the one-shot profiles. Because prompts are line-delimited, keep prompts single-line for purely line-based wrappers (multi-line prompts are sent verbatim and may be read as several lines).
- **Queue:** prompts are strictly FIFO. While a prompt runs, new prompts return `position: 1..n` and wait. `POST /stop` clears the queue and kills the active process tree.
- **Stop → prompt:** a stopped session accepts a new prompt; the agent process is respawned (interactive) or a new one-shot run starts.

On Windows, commands run through `cmd.exe` (`shell: true`) because npm-installed CLIs are `.cmd` shims; parameters are quoted, and tree kill uses `taskkill /PID <pid> /T /F`. On POSIX, children are spawned directly in their own process group (`detached: true`) and killed with `kill(-pid, SIGTERM)` then `SIGKILL`.

## Security model

pocketagent gives a browser full control over coding agents that can edit files and run commands on your machine. Treat the token like an SSH key.

| Control | What pocketagent does |
|---|---|
| **Access token** | 24 random bytes, base64url (192 bits), generated on every `serve` unless `POCKETAGENT_TOKEN` / `--token` is set. Printed in the URL/QR and via `pair`. |
| **Constant-time compare** | Provided and expected tokens are SHA-256 hashed and compared with `crypto.timingSafeEqual`, so length and prefix differences don't leak through timing. Missing, empty or non-string tokens fail. |
| **Token transport** | `Authorization: Bearer <token>` or `?token=<token>`. The query parameter exists because `EventSource` cannot set headers and because QR links must carry it. The PWA saves the token to `localStorage` and removes it from the address bar on load. |
| **Localhost default** | `serve` binds `127.0.0.1` unless you pass `--host` (0.0.0.0) or `--bind <addr>`. `--public-url` only changes the URL printed/encoded for reverse proxies; it does not widen the bind address. |
| **Opt-in exposure** | `--host` prints a warning. On untrusted Wi-Fi, use `tailscale serve` + `--public-url` instead of raw LAN HTTP. Tailscale Funnel is not recommended. |
| **Rate limit** | Fixed-window per-IP limit on `/api/*`: 180 requests per 60 s by default. Exceeding it returns `429` with `Retry-After`, plus `X-RateLimit-Limit/Remaining/Reset` headers. The static PWA shell is exempt. Keys come from the socket address, not `X-Forwarded-For`; counters reset on restart. |
| **Transport** | No TLS in the box. Plain HTTP is fine on localhost or a trusted tailnet/LAN; for phone installs and untrusted networks put Tailscale Serve (or another HTTPS proxy) in front. |
| **Browser hardening** | Strict CSP on the HTML shell (`default-src 'self'`, no remote scripts/styles/connections), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`. No CORS headers are sent. API responses use `Cache-Control: no-store`; the service worker never caches `/api/`. |
| **Output safety** | ANSI→HTML escaping happens before spans are built, so terminal output containing `<script>` is inert text. Prompts/system lines are rendered with `textContent` in the PWA. |
| **Auth surface** | Only `GET /api/health` (liveness + version, no session data) is public. Every other `/api/*` route requires the token. |
| **State on disk** | `.pocketagent/server.json` holds the live token (mode `0600` on POSIX; removed on graceful shutdown). Session logs and mock diffs in `.pocketagent/sessions/` are **not encrypted** — they contain prompts and agent output. `.pocketagent/` is in `.gitignore`; add it to your own project's `.gitignore` if you run `serve` inside a repo. |

**Trust boundary and known limits**

- The token grants full control of the agents pocketagent spawns. Anyone with it can send arbitrary prompts to agents running with **your user's privileges** in the session's working directory. That is the product; there is no read-only mode.
- Agent specs (`--agent` / the UI's *Custom command*) are arbitrary command lines by design. The HTTP API accepts an `agent` string when creating a session; a token holder can therefore execute commands as you. Do not expose pocketagent to people you would not give a shell.
- Prefer Tailscale Serve (tailnet-only HTTPS) over port-forwarding. If you use Funnel, rotate tokens by restarting `serve` without a fixed `POCKETAGENT_TOKEN`.
- Prompts are passed on argv for `{prompt}` one-shot agents, so they are briefly visible in the OS process list. Interactive and stdin profiles keep prompts out of argv.
- Rate limiting is intentionally simple (fixed window, in-memory, socket IP). Behind a local reverse proxy all clients share one bucket. It is a speed bump, not a DDoS defense.
- No sandboxing: agents run with your permissions in the chosen directory. Use the agents' own permission modes, OS users, containers or a dedicated machine if you need isolation.
- Session metadata/logs and tokens are stored unencrypted on disk. Don't paste secrets you would not put in shell history.
- Found a vulnerability? Please open a private security advisory rather than a public issue (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## HTTP API

Base URL: `http://<host>:<port>`. All routes except `/api/health` require `Authorization: Bearer <token>` or `?token=<token>`. Errors are JSON: `{"error":"code","message":"…"}`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| `GET` | `/api/health` | public | — | `200 {"ok":true,"name":"pocketagent","version":"0.1.0","uptimeSec":…,"time":…}` |
| `GET` | `/api/info` | yes | — | Defaults for the UI: `defaultAgent`, `defaultCwd`, `stripAnsi`, `maxBufferLines`, `simDelayMs`, `interactiveIdleMs`, `platform`, `host`, `port`. |
| `GET` | `/api/sessions` | yes | — | `200 {"sessions":SessionSnapshot[]}` sorted by last activity. |
| `POST` | `/api/sessions` | yes | `{"agent?":"sim\|claude\|codex\|opencode\|gemini\|<cmd --args>","cwd?":"…","name?":"…","stripAnsi?":false}` | `201 {"session":…}` + `Location`. Creating never spawns a process; spawning is lazy on first prompt. |
| `GET` | `/api/sessions/:id` | yes | optional `?since=<seq>` | `200 {"session":…,"lines":OutputLine[]}`. Without `since`, returns the current ring buffer (up to 2000 lines). |
| `DELETE` | `/api/sessions/:id` | yes | — | `200 {"ok":true,"id":…}`. Kills the process tree, closes SSE (`deleted` event), removes `.json/.jsonl/.diff`. |
| `POST` | `/api/sessions/:id/prompt` | yes | `{"prompt":"…"}` (`text` accepted as alias; 1–32,000 chars after trim) | `202 {"ok":true,"promptId":"p_…","position":0,"queued":0,"session":…}`. `position` is `0` if it started now, else 1-based queue slot. |
| `POST` | `/api/sessions/:id/stop` | yes | `{}` or empty | `200 {"ok":true,"killed":bool,"cleared":n,"session":…}`. Status becomes `stopped`. |
| `GET` | `/api/sessions/:id/stream` | yes | SSE; `?since=<seq>` or `Last-Event-ID` header | `text/event-stream`. Replays state, missed `line` events (`id: <seq>`), current state, then live events. |
| `GET` | `/api/sessions/:id/diff` | yes | — | `200 {"sessionId","source":"git"\|"mock","cwd","isRepo","diff","filesChanged","truncated","generatedAt"}`. |

**Session snapshot fields:** `id`, `name`, `cwd`, `agent` (`sim|claude|codex|opencode|gemini|custom`), `agentSpec`, `agentLabel`, `status` (`idle|working|stopped|exited|error`), `started`, `lastActivity`, `exitCode`, `running` (a real child process is alive), `queueLength`, `stripAnsi`, `promptCount`.

**Output line fields:** `seq` (starts at 1), `ts`, `stream` (`stdout|stderr|system|prompt`), `text` (raw ANSI, or stripped when `stripAnsi` is on), `html?` (sanitized spans; absent for prompt lines and stripped sessions), `promptId?` (on prompt lines).

**SSE events**

| Event | Data | Notes |
|---|---|---|
| `line` | `OutputLine` | Has SSE `id: <seq>` so `Last-Event-ID` works. Only lines with `seq > since` are sent. |
| `state` | `SessionSnapshot` | Sent on connect, after replay, and on every status/queue change. |
| `deleted` | `{"id":"…"}` | Session was deleted; the stream ends after this frame. |
| `shutdown` | `{"ok":true}` | Server is closing; the stream ends. |
| `: ping <ts>` | — | SSE comment heartbeat every 15 s. |

**Status codes:** `400` (`invalid_body`, `invalid_json`, `invalid_cwd`, `invalid_agent`, `invalid_prompt`), `401` (`unauthorized`), `404` (`session_not_found`, `not_found`), `405` (`method_not_allowed`, with `Allow`), `413` (`prompt_too_long`, `payload_too_large`), `429` (`rate_limited`, with `Retry-After`), `500` (`internal_error`). Request bodies are capped at 256 KB.

```sh
# health
curl http://127.0.0.1:8787/api/health

# create a demo session
curl -X POST http://127.0.0.1:8787/api/sessions \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"agent":"sim","name":"demo"}'

# prompt it (use ?token= for curl too if you like)
curl -X POST http://127.0.0.1:8787/api/sessions/$ID/prompt \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"prompt":"Add an excited option to greet()"}'

# watch the stream (SSE stays open; curl -N disables buffering)
curl -N "http://127.0.0.1:8787/api/sessions/$ID/stream?token=$TOKEN&since=0"

# diff
curl http://127.0.0.1:8787/api/sessions/$ID/diff -H "Authorization: Bearer $TOKEN"
```

## The PWA

The whole frontend is a single HTML document embedded in `src/pwa.ts` (inline CSS + JS, zero CDN, zero build step). The server also exposes:

- `/manifest.webmanifest` — name, standalone display, theme/background colors, 192×192 and 512×512 PNG icons (plus a maskable 512).
- `/sw.js` — service worker. Precaches `/`, the manifest and icons; serves navigations network-first with the cached shell as offline fallback; caches static assets; **never intercepts `/api/`**, so SSE and API calls always hit the network.
- `/icon-192.png`, `/icon-512.png`, `/icon.svg`, `/favicon.ico` — PNGs are generated in pure TypeScript at first request (zlib + CRC32) and cached in memory.

UI behavior worth knowing:

- **Token handling:** `?token=` is saved to `localStorage` and stripped from the URL with `history.replaceState`. A rejected token clears storage and shows the pairing screen, where you can paste a token or a full URL.
- **Reconnect:** SSE is wrapped in a controlled reconnect loop with backoff. Before reconnecting it calls `GET /api/sessions/:id?since=<lastSeq>` to reconcile missed lines, detect deletes (`404`), and catch expired tokens (`401`). Then it reopens SSE from `lastSeq`.
- **Rendering:** consecutive agent lines share one monospace block; ANSI colors arrive as sanitized `html` spans; prompts are right-aligned bubbles; system/stop notices are centered; stderr lines are tinted red.
- **Queue tray:** prompts that return `position > 0` appear in a "Queued #n" tray and disappear when their prompt line arrives (matched by `promptId`).
- **Scroll:** auto-follows new output unless you scroll up; then a "↓ Jump to latest" pill appears.
- **Install:** captures `beforeinstallprompt` and shows an *Install* button. Installing to the home screen and offline shell need a secure context — use Tailscale Serve HTTPS (or localhost). On iOS use Safari → Share → Add to Home Screen.
- **Keyboard:** on pointer-fine devices Enter sends and Shift+Enter adds a newline; on touch devices use the Send button so Enter can insert newlines in multi-line prompts.

## Architecture

```mermaid
flowchart LR
  Phone["📱 Phone PWA<br/>single embedded HTML/CSS/JS<br/>offline shell · installable"]
  subgraph PC["Your PC — pocketagent serve (Node 20+)"]
    HTTP["HTTP server<br/>token auth · per-IP rate limit<br/>REST + SSE + static PWA"]
    Manager["SessionManager<br/>FIFO prompt queue · 2000-line ring buffer<br/>ANSI→HTML · tree kill · subscribers"]
    Sim["sim agent<br/>scripted lines + mock diff"]
    Agents["claude / codex / opencode / gemini<br/>or custom command"]
    Git["git diff (or mock diff)"]
    Disk[(".pocketagent/sessions/<br/>id.json · id.jsonl · id.diff")]
    HTTP --> Manager
    HTTP --> Git
    Manager --> Sim
    Manager --> Agents
    Manager --> Disk
    Manager -- "line / state events" --> HTTP
    Git --> HTTP
  end
  Phone -- "HTTPS via Tailscale Serve<br/>or LAN HTTP with --host" --> HTTP
```

**Flow:** the PWA opens SSE to `/api/sessions/:id/stream`. `SessionManager` emits every output line and state change to subscribers; the HTTP layer serializes them as SSE frames with `id: seq`. Prompts go to `POST …/prompt`, enter the per-session queue, and are written to stdin (or substituted into argv for `{prompt}` profiles) only when the previous prompt completes. Every line is appended to `.pocketagent/sessions/<id>.jsonl` before fan-out, and session metadata is persisted atomically (temp file + rename) on status changes and throttled during streaming. On server restart, sessions are reloaded from disk; any session that was `working` becomes `exited` with a warning line, and its sequence numbering continues from the log.

## CLI reference

```
pocketagent <command> [options]

serve      Start the server and print a QR code to pair your phone
pair       Print QR + URL + token for a running server (reads .pocketagent/server.json)
sessions   List recorded sessions [--json]
doctor     Check Node, git, agent CLIs, network and state directory health
```

### `pocketagent serve`

| Flag | Default | Description |
|---|---|---|
| `--port <n>` | `8787` | Listen port. `0` picks a random free port. |
| `--agent <spec>` | `sim` | Default agent: `sim`, `echo`, `claude`, `codex`, `opencode`, `gemini`, or `"cmd --args"`. |
| `--cwd <dir>` | current dir | Default working directory for sessions. |
| `--host` | off | Bind `0.0.0.0` (LAN / Tailscale). Without it, binds `127.0.0.1`. |
| `--bind <addr>` | `127.0.0.1` | Explicit bind address (e.g. a Tailscale IP). |
| `--public-url <url>` | — | URL to put in the QR/`pair` output when behind Tailscale Serve or another HTTPS proxy. |
| `--strip-ansi` | off | Emit stripped plain text instead of colored HTML spans. |
| `--state-dir <dir>` | `./.pocketagent` | Where `server.json` and `sessions/` live. |
| `--sim-delay <ms>` | `70` | Delay between sim agent lines. |
| `--idle-ms <ms>` | `4000` | Interactive custom agents: quiet time before a prompt counts as complete. |
| `--max-buffer <n>` | `2000` | Ring buffer size in lines per session. |
| `--no-qr` | off | Don't print the QR code. |
| `--token <t>` | random | Fixed token. Prefer `POCKETAGENT_TOKEN` so it doesn't appear in shell history/process lists. |

`POCKETAGENT_TOKEN` sets a stable token when `--token` is not passed. Environment passed to agents includes `POCKETAGENT_SESSION_ID`, `TERM=xterm-256color`, `COLORTERM=truecolor`, `FORCE_COLOR=1`, and `NO_COLOR` removed.

### `pocketagent pair [--json] [--no-qr] [--state-dir <dir>]`

Reads `.pocketagent/server.json` (walking up from the current directory if `--state-dir` is omitted), checks `GET /api/health`, then prints QR + URL + token. Exits `0` when the server is alive, `1` when no state exists or the health check fails (stale state still prints the last known info; `--json` reports `running: false`).

### `pocketagent sessions [--json] [--state-dir <dir>]`

Reads `.pocketagent/sessions/*.json` from disk — works offline. Text mode prints a table (`ID`, `STATUS`, `AGENT`, `NAME`, `STARTED`, `LAST ACTIVITY`); `--json` prints the raw metadata array.

### `pocketagent doctor [--json] [--cwd <dir>] [--state-dir <dir>]`

Checks: Node ≥ 20, QR encoder, state directory writability, `git` availability, whether cwd is a git repo, presence of `claude`/`codex`/`opencode`/`gemini` on `PATH` (with install hints), whether port 8787 is free, and enumerates LAN/Tailscale IPv4 interfaces. Exits non-zero only when a required check fails (Node, QR encoder, writable state dir). `--json` emits the full report for scripts.

### State directory layout

```
.pocketagent/
  server.json          # live server state for `pair` (token, urls, pid, port); 0600 on POSIX; removed on clean shutdown
  sessions/
    <id>.json          # session metadata snapshot (status, name, cwd, agentSpec, timestamps, …)
    <id>.jsonl         # append-only OutputLine log — full history, even beyond the ring buffer
    <id>.diff          # mock unified diff written by the sim agent on first prompt
```

Want pocketagent to auto-start? [`examples/pocketagent.service`](examples/pocketagent.service) is a sample systemd *user* unit.

## Roadmap

Not implemented yet — honest list of where this goes next:

- [ ] **Push notifications** when a long prompt finishes or fails (Web Push + VAPID; service worker already exists).
- [ ] **Voice input** in the composer (Web Speech API where available, optional local Whisper hook) for "prompt from the couch" without typing.
- [ ] **End-to-end encryption / relay** so a phone can reach a PC behind NAT without opening a port or trusting a relay with plaintext.
- [ ] **Structured agent adapters** (Claude `--output-format stream-json`, Codex `--json`, OpenCode server API) for exact tool-call rendering and approval gates.
- [ ] **Tool-approval prompts** surfaced as Allow/Deny buttons on the phone instead of auto-accept permission modes.
- [ ] **File and image attachments** in prompts (drag into PWA, saved to the session cwd).
- [ ] **PWA shortcuts & share target** ("New session with…", share text to an agent).
- [ ] **Multi-session overview** with live last-line previews and unread badges.

Have a strong opinion on order? Open an issue with the use case.

## Development

```sh
npm install
npm run build        # tsc → dist/ (strict, NodeNext ESM; includes tests)
npm test             # builds, then runs node:test on dist/test/*.test.js
node dist/src/cli.js serve --agent sim
```

**Tests - 97 passing on Node 26 / Windows, run via `npm test`:**

| File | Covers |
|---|---|
| `test/ansi.test.ts` | ANSI stripping (CSI, OSC hyperlinks, charset, 8-bit CSI), ANSI→HTML spans (basic, bright, 256-color, truecolor, colon sub-params, bold/dim/italic/underline/strike/inverse/reset), HTML escaping. |
| `test/agents.test.ts` | Command-line tokenizer (quotes, escapes, Windows paths), Windows quoting, agent profile resolution. |
| `test/auth.test.ts` | Token hashing and constant-time comparison, bearer/query extraction (including blank headers), masking, and random base64url generation. |
| `test/session.test.ts` | `SessionManager` with `sim`: create, prompt, incremental streaming, ANSI HTML, ring buffer, sequential queue, stop + resume, concurrent sessions, persistence across restarts, stripAnsi, invalid inputs, crash recovery, real child processes (interactive stdin bot, `{prompt}` one-shot bot, missing command, kill). |
| `test/api.test.ts` | HTTP end-to-end on an ephemeral port: health, auth reject/accept (bearer + query), create → prompt → SSE → queue/stop → diff → delete, SSE replay via `since`/`Last-Event-ID`, rate limit 429, validation/405s, PWA shell/manifest/SW/icons/CSP, git vs mock diff. |
| `test/diff.test.ts` | Mock diff shape, git diff clean/modified/staged/unborn, non-repo fallback, truncation. |
| `test/fsutil.test.ts` | Atomic file writes (strings and buffers, shorter overwrites, temp-file cleanup when the target cannot be written), JSON reads for valid/missing/corrupt/empty files, `safeUnlink`, `ensureDir`, `isDirectory`, `dirnameSafe`. |
| `test/network.test.ts` | Network helpers (`isTailscaleIp`, `isPrivateLanIp`, `isLoopbackHost`, `isWildcardHost`, `normalizePublicUrl`, `buildAccessUrls`) and the fixed-window `RateLimiter` (window rollover, per-key buckets, `reset`). |
| `test/icons.test.ts` | PNG structure, dimensions, zlib IDAT, caching. |
| `test/cli.test.ts` | `--help`, `--version`, usage errors, `doctor`, `pair`/`sessions` offline and against a live server, stale state, spawned `serve` process smoke. |
| `test/rate-limit.test.ts` | `RateLimiter` on its own: limit + retry hint, window rollover, per-key buckets and `reset()`, option sanitising for NaN/Infinity/fractional values, expired-bucket pruning past 2048 keys. |
| `test/state.test.ts` | `expandHome` prefix handling, `findStateDir` walking up to the nearest `.pocketagent` directory (skipping a same-named file) and its fallback, server state write/read round trip, null for missing/corrupt/incomplete state files, and `removeServerState` pid/token matching. |
| `test/qr.test.ts` | `renderQr` half-block QR output (non-empty, trailing whitespace trimmed, different payloads give different codes) and `indentLines` prefixing every line including empty ones. |

**Not covered by automated tests (verify on your setup):** vendor CLIs (`claude`, `codex`, `opencode`, `gemini`) end to end, real mobile browsers/PWA installation and offline behavior, real Tailscale Serve TLS, and POSIX process-group kill on Linux/macOS (the suite runs on Windows and Linux in CI; interactive bot tests exercise the platform-specific kill path). See [`CONTRIBUTING.md`](CONTRIBUTING.md) for how to add agent profiles and tests.

## Related

Built in the same star-forge batch as two sibling projects — different tools, same "small, self-hosted, no nonsense" energy:

- **[fleetdeck](https://github.com/k1yr5/fleetdeck)** - runs a fleet of coding-agent CLIs in parallel git worktrees and merges the winner.
- **[sayclick](https://github.com/k1yr5/sayclick)** - voice and screen computer-use agent that works with any model, cloud or local, and traces every action.

More pocketagent material in this repo:

- [`docs/SECURITY.md`](docs/SECURITY.md) — full threat model, token lifecycle, Windows `.cmd` shim caveats and hardening notes.
- [`docs/TAILSCALE.md`](docs/TAILSCALE.md) — step-by-step Tailscale setup from a Windows PC to your phone, including away-from-home testing.
- [`docs/COMPARISON.md`](docs/COMPARISON.md) — how pocketagent compares with hosted dashboards, SSH apps and relays (and where it is honestly weaker).
- [`docs/FAQ.md`](docs/FAQ.md) — common questions and troubleshooting.
- [`docs/SHOWCASE.md`](docs/SHOWCASE.md) — one evening with pocketagent, narrated click by click.
- [`docs/PITCH.md`](docs/PITCH.md) — taglines, blurbs, talking points and what not to claim.
- [`extras/README.md`](extras/README.md) — community agent presets (`claude`, `codex`, `opencode`, `gemini`, `aider`, `sim`) with a schema and version-drift notes, plus [`extras/pwa-testing.md`](extras/pwa-testing.md) for testing the PWA on desktop and phone.
- [`launch/LAUNCH.md`](launch/LAUNCH.md) — Show HN, X thread, Reddit drafts and title hooks.
- [`assets/`](assets/) — banner, logo, phone frame, social preview (SVG).
- [`examples/`](examples/) — custom agents, curl walkthrough, Tailscale Serve guide, systemd unit.

## Star CTA

If pocketagent gets you off your chair — or just makes you smile at the idea of merging a PR from the couch — **star the repo**. Stars help other people find a self-hosted alternative that keeps their code, keys and agents on their own machine.

- ⭐ **Star** this repo if you want more small, local-first developer tools.
- 📱 **Share your QR setup** (never your token) with `#pocketagent`.
- 🐛 **Open an issue** with the agent CLI you use — the compatibility table grows from real reports.

## License & contributing

MIT © pocketagent contributors. See [LICENSE](LICENSE).
Contributions are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Use the issue templates for bugs, features and agent adapters.
