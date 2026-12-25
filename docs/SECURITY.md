# security and threat model

pocketagent lets a phone drive coding agents on your computer. That is a useful amount of power, so this document is deliberately blunt about what the token protects, what it does not, and where you should and should not run the server.

**The short version:** the pairing token is the security boundary. Anyone who has the token can run agent commands of their choosing with your user account's privileges and read everything those agents print. pocketagent binds to `127.0.0.1` by default for that reason. When you expose it beyond localhost, use **Tailscale** — either bound to the Tailscale IP (`--bind 100.x.y.z`) or behind **Tailscale Serve** (`--public-url https://…` + `tailscale serve --bg 8787`). Do not port-forward it and do not put it on the public internet.

---

## 1. What pocketagent is, in trust terms

- A single-user, self-hosted tool: one Node.js process, one shared bearer token, no user accounts, no roles, no cloud relay, no telemetry.
- It spawns agent CLI processes (Claude Code, Codex, OpenCode, Gemini, or a custom command line) in a working directory you choose, pipes their stdout/stderr into a transcript, streams that transcript to paired browsers over Server-Sent Events (SSE), and lets the client queue prompts, stop the process tree and request a diff.
- It does not sandbox the agents. The agent processes run with **your** user privileges, **your** environment variables, and whatever permissions their own CLIs apply.
- It is not a multi-tenant service. Do not run one pocketagent instance for several people who should not be able to control each other's sessions. One token controls every session on that server.

If you would not hand someone an unlocked terminal on your machine, do not hand them the QR code.

---

## 2. Assets, adversaries and trust boundaries

### Assets worth protecting

| Asset | Why it matters |
| --- | --- |
| The pairing token | Full control of sessions: spawn agents, send prompts, stop processes, read transcripts and diffs. |
| Your source code and working tree | Agents read and write files in the session's working directory. |
| Secrets the agent can see | Environment variables inherited by the agent (API keys for model providers, cloud credentials, tokens), `.env` files, SSH keys, shell config the agent can read. |
| Session transcripts and diffs | Stored on disk in `.pocketagent/sessions/`; may include anything the agent printed, including secrets. |
| The machine itself | The server runs as your user; agents can spawn tools, run tests and execute arbitrary project scripts. |

### Adversaries to consider

| Adversary | Can they reach the server? | Notes |
| --- | --- | --- |
| Random internet host | No, unless you port-forward or use Funnel | Scanner traffic finds open ports quickly. |
| Someone on the same LAN / Wi-Fi | Only when you use `--host` / a LAN `--bind` | Plain HTTP; someone with the Wi-Fi key or a foothold on the LAN can sniff or tamper. |
| Someone on your tailnet | Only if Tailscale ACLs allow it and they have the token | Tailscale authenticates devices; the token is a second factor for pocketagent itself. |
| A website you visit in the same browser | No token access | Cross-origin reads are blocked, no CORS headers are sent, and auth is a bearer token rather than a cookie. |
| Someone holding your unlocked phone or browser profile | Yes, if the browser is paired | The token lives in `localStorage`; there is no per-device lock beyond your phone's lock screen. |
| Another local user on the same machine | Possibly | Can read `.pocketagent/` if file permissions allow it (see §7). |
| A compromised dependency or a bug in pocketagent | — | Reduces to whatever the token already allows, plus local file access. |

### Trust boundaries

1. **Phone browser ↔ server.** Authenticated by bearer token on every `/api/*` request except `GET /api/health`. Confidentiality and integrity of this hop depend entirely on the network: plain HTTP on LAN, WireGuard with Tailscale, TLS with Tailscale Serve.
2. **Server ↔ agent process.** Same OS user, inherited environment, no sandbox. The agent is trusted code that you chose to install or configure.
3. **Server ↔ disk.** `.pocketagent/` holds `server.json` (while running), session metadata, full transcripts and sim diff artifacts in plaintext.

---

## 3. The pairing token: URL, QR, storage and rotation

### How it is generated and checked

- By default the server generates **24 random bytes** (`crypto.randomBytes(24)`) encoded as base64url — 32 characters, 192 bits of entropy — each time it starts.
- You can pin a token with `--token <value>` or the `POCKETAGENT_TOKEN` environment variable. A non-empty explicit value always wins over the random one.
- Every authenticated request must present it as `Authorization: Bearer <token>` (what the PWA's API calls do) or `?token=<token>` (what the QR URL and the browser's `EventSource` use, because `EventSource` cannot set custom headers).
- Comparison is constant-time: both sides are SHA-256 hashed and compared with `crypto.timingSafeEqual`, so length and prefix do not leak through timing. Empty tokens are rejected.
- `GET /api/health` is public and returns only `{ ok, name, version, uptimeSec, time }`. The static PWA shell (`/`, `/manifest.webmanifest`, `/sw.js`, icons) is also public; it contains no session data. **Every other `/api/*` route requires the token.**

### What the token can do

Presenting a valid token lets a client:

- list, read, delete and create sessions;
- create a session with **any agent spec** and **any existing working directory** the user can read (see §6);
- send prompts (up to 32,000 characters each), stop running sessions (killing the process tree and clearing the queue);
- read transcript lines, open SSE streams, and fetch diffs from any git repository the working directory is inside (or the mock diff).

That is effectively the ability to run commands of the holder's choosing as your user and read the output. Treat the token as a password to your terminal, not as a "session code".

### Lifecycle in the QR code and URL

1. `pocketagent serve` prints a QR code and a URL of the form `http://<host>:<port>/?token=<token>` (or `https://<public-url>/?token=<token>` when `--public-url` is used). `pocketagent pair` reprints the same information from `.pocketagent/server.json`.
2. When a browser opens `/?token=…`, the embedded PWA reads the token, saves it in `localStorage` under the key `pocketagent.token`, and immediately calls `history.replaceState` to remove `token` from the address bar. Pairing by hand works too: paste either the token or the full URL into the "Pair this device" screen.
3. API calls use `Authorization: Bearer …`. The SSE stream (`/api/sessions/:id/stream?token=…&since=…`) puts the token in the query string because the browser's `EventSource` API has no header option.

### Where the token leaks, and what to do about it

| Leak vector | Reality | Mitigation |
| --- | --- | --- |
| QR code on screen | Anyone who sees or photographs it is paired | Don't show it on streams, calls, or shared screenshots; use `--no-qr` while screen sharing and pair from a terminal only you see. |
| Terminal banner / `pair` output | The token is printed in plaintext | Keep terminal scrollback private; run `clear` after pairing; avoid `--token` on shared shell history. |
| URL before the PWA strips it | The initial request URL (with token) is visible to anything that logs HTTP requests between phone and server, and may briefly exist in browser history/bookmarks if copied | Use Tailscale (encrypted hop) or HTTPS via Serve; don't paste token URLs into chat or notes. |
| SSE request URL | Contains `?token=` on every stream connection and reconnect | Same as above: encrypted transport with Tailscale; this is why plain HTTP on an untrusted LAN is a bad idea. |
| `.pocketagent/server.json` | Stores `token`, `pid`, host, port and URLs while the server runs | Written with mode `0600` on POSIX (owner-only); on Windows normal user-profile ACLs apply. Removed on clean shutdown. |
| `--token` / `POCKETAGENT_TOKEN` | A fixed value survives restarts and may be reused elsewhere | Use a long random value (32+ characters) generated with a password manager or `crypto.randomBytes`. Never reuse a token from another service. |
| Browser `localStorage` | Anyone with the unlocked phone/browser profile can use the paired tab or read the token in devtools | Lock your phone; use a dedicated browser profile if you share a device; clear site data to unpair a device. |
| Contracted `localStorage` on the same origin | Another app on the same origin could read it | Don't host other apps on the same `host:port` or `*.ts.net` hostname. |

### Rotation and revocation

- **Default (random token):** restart the server. A new token is issued, every previously paired browser gets `401` and is sent back to the "Pair this device" screen with *"That token was rejected."* Re-pair with `pocketagent pair`.
- **Fixed token (`--token` / `POCKETAGENT_TOKEN`):** restart with a different value to rotate.
- There is no per-device login, session cookie, or remote logout button. To forget a token on a phone, clear site data for that origin (or use the browser's site settings).
- Deleting `.pocketagent/server.json` while the server runs breaks `pair` but does not invalidate the token in memory.

---

## 4. Network exposure: localhost default vs `--host`

### Binding behavior

| Flag | What the server listens on | Reachable from |
| --- | --- | --- |
| *(none)* | `127.0.0.1:8787` | Only the same computer (`http://localhost:8787`). Phones cannot connect; the banner says "Local URL (this PC only)" and explains how to change it. |
| `--host` | `0.0.0.0:8787` | Every IPv4 interface: LAN, Tailscale, VPN adapters, containers. The banner prints an explicit warning. |
| `--bind 100.x.y.z` | That Tailscale address only | Only devices on your tailnet. |
| `--bind 192.168.x.x` | That one LAN address | Only that LAN. |
| `--bind 0.0.0.0` | Same as `--host` | All interfaces. |

Details that matter in practice:

- `--host` is a **boolean switch** that binds all interfaces. It takes no address argument. If you pass both `--host` and `--bind`, `--host` wins.
- When bound to a wildcard address, the QR code prefers addresses in this order: **Tailscale first, then private LAN, then other non-internal IPv4 addresses**, with localhost appended last. So `--host` on a machine with Tailscale produces a Tailscale URL in the QR code — but the port is still open on your LAN and every other interface. Prefer `--bind 100.x.y.z` if you want tailnet-only.
- `127.0.0.1` is a secure context in browsers, so the full PWA (service worker, install prompt) works on the computer itself at `http://localhost:8787`. A LAN IP over HTTP is not a secure context.
- `--public-url https://…` changes only the URL printed and encoded in the QR code (for Tailscale Serve or another TLS reverse proxy); it does not change the bind address or add TLS to pocketagent itself.

### No TLS on LAN — what that actually means

pocketagent itself speaks **plain HTTP** (`http.createServer`). There is no built-in TLS. When you run with `--host` or a LAN `--bind`, the following cross your Wi-Fi/Ethernet in cleartext:

- the token (in the QR URL request, in SSE query strings, and in `Authorization` headers on every API call);
- every prompt you send and every line of terminal output you receive;
- diffs, session names, working-directory paths and agent command lines;
- the PWA shell itself (HTML, JavaScript, manifest).

On a normal WPA2/WPA3 home network, the radio link between a device and the access point is encrypted, so a passive outsider outside your house cannot casually read it. That is the limit of the protection. Anyone who knows the Wi-Fi password — guests, a compromised smart-home device, a roommate's laptop — or anyone who can perform ARP spoofing or run a rogue access point on the same network can read and modify plain HTTP traffic. Because the app shell is also served over HTTP, an active attacker on the LAN could alter the JavaScript your phone runs and capture the token. Open Wi-Fi, hotel Wi-Fi, coworking spaces and captive portals should be treated as hostile.

What you get and give up:

- **Plain HTTP on LAN:** zero setup, works in any browser, but no confidentiality/integrity against the local network and no installable PWA. Acceptable only on a network you control and trust, for short sessions.
- **`--bind 100.x.y.z` (Tailscale, no Serve):** WireGuard encrypts the hop between phone and PC, so sniffing the Wi-Fi or the internet path yields ciphertext. The browser still sees `http://100.x.y.z`, so it is not a secure context: the app works in a tab and can be added as a home-screen shortcut, but Chrome won't register the service worker or offer installation. Token-in-URL is safe on the wire here because the wire is the encrypted tunnel.
- **Tailscale Serve + `--public-url https://…`:** real HTTPS on your tailnet, browser secure context, full installable PWA, pocketagent stays bound to `127.0.0.1`. This is the recommended remote setup.

### Tailscale vs. router port forwarding

| | Router port forwarding to pocketagent | Tailscale |
| --- | --- | --- |
| Exposure | Entire public internet | Only devices you signed in to your tailnet |
| Encryption | None — plain HTTP unless you add a TLS proxy yourself | WireGuard end-to-end; HTTPS with Tailscale Serve |
| Token/stream interception | Possible at any hop or by an on-path attacker | Not readable on the wire |
| Scanner noise | Constant bot traffic on the open port | None — no inbound port is opened |
| Works behind CGNAT | Often no (no public IP, port forwarding impossible) | Yes — outbound connections and NAT traversal |
| Who can authenticate | Anyone with the token; rate limiting is per source IP and distributed sources bypass it | Tailnet device identity first, then the token |
| Failure modes | Misconfigured firewall, exposed service on reboot, weak fixed token | Tailscale outage or misconfigured ACLs can cut access; Tailscale coordination plane is a dependency |
| Recommendation | **Don't** | **Recommended** |

Port forwarding turns a single-token, single-user tool into an internet-facing service with no second factor and no encryption. Even a perfect random token would cross the internet in cleartext inside URLs and SSE query strings. Don't do it.

**Tailscale's residual trust:** Tailscale's coordination server distributes keys and device identities, and its DERP relays forward encrypted packets when a direct path is unavailable. It does not hold your token or plaintext terminal traffic, but it is part of your availability and identity supply chain. Harden your Tailscale account with MFA, review devices regularly, prefer `--bind 100.x.y.z` or Serve over `--host`, never enable **Funnel** (which would publish the port to the public internet), and use ACLs if your tailnet has devices you don't fully control. For a fully self-managed control plane, Headscale is a compatible alternative (not covered by this guide). See [TAILSCALE.md](TAILSCALE.md) for setup.

---

## 5. Rate limiting and abuse resistance

- Every `/api/*` request is subject to a fixed-window limiter keyed by the TCP peer address (`req.socket.remoteAddress`). Defaults: **180 requests per 60-second window per IP**.
- The limiter runs **before** authentication, so failed token guesses, `/api/health` probes and unauthorized requests all consume from the same bucket. Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`; when the bucket is exhausted the server replies `429 Too Many Requests` with `Retry-After` and does not execute the request.
- Long-lived SSE streams are counted once when the stream is opened; individual lines pushed over the stream are not counted.
- Buckets are kept in memory and expired buckets are pruned when the map grows beyond 2,048 keys.
- These limits are built into `startServer()` (`rateLimitMax`, `rateLimitWindowMs`); the CLI does not currently expose flags for them.

What this does and does not buy you:

- **It does** make online guessing of a human-chosen `--token` value slow from a single IP, and stops a runaway client (or a buggy script) from hammering the API.
- **It does not** protect a weak fixed token from a distributed attacker who can send requests from many IPs. A random 24-byte token does not need rate limiting to resist guessing; that is why random is the default.
- **It does not** limit SSE connections, session count, session log size on disk or prompt size beyond the per-prompt limit (32,000 characters) and the request-body limit (256 KB). A token holder can exhaust disk or memory; the token holder is already trusted.
- **Behind Tailscale Serve or another reverse proxy**, every connection arrives from `127.0.0.1`, so all proxied clients share a single 180/min bucket and pocketagent cannot tell them apart (it does not trust `X-Forwarded-For`). For one phone this is a non-issue: the PWA polls the session list at most every 4 seconds while visible (about 15 requests/minute) and otherwise holds one SSE stream.
- Per-IP limiting is not a DDoS defense. The mitigation for DDoS is not exposing pocketagent to the internet in the first place.

---

## 6. What can be spawned: the command allowlist question

This is the part where marketing and reality diverge in most tools, so here is exactly how pocketagent works.

### Built-in profiles

| Agent name | Mode | Command spawned | Prompt delivery |
| --- | --- | --- | --- |
| `sim` (also `echo`) | built-in | *none* — scripted locally | never leaves the server |
| `claude` | stdin one-shot | `claude -p --permission-mode acceptEdits` | written to stdin, stdin closed. Auto-approves file edits; other tools follow your Claude settings / `--allowedTools`. |
| `codex` | stdin one-shot | `codex exec --sandbox workspace-write --skip-git-repo-check -` | written to stdin, stdin closed. Writes are confined to the workspace sandbox. |
| `opencode` | arg one-shot | `opencode run --auto` + prompt as one argument | substituted for `{prompt}` in argv. `--auto` auto-approves anything not explicitly denied. |
| `gemini` | arg one-shot | `gemini --output-format text --approval-mode auto_edit --skip-trust -p` + prompt as one argument | substituted for `{prompt}` in argv. `auto_edit` allows file edits; shell commands stay blocked. |
| any other string | custom | parsed as `command arg1 arg2 …` | stdin lines if long-lived, or `{prompt}` substitution per run |

Agent names are matched case-insensitively first; anything that is not `sim`, `claude`, `codex`, `opencode` or `gemini` is parsed as a custom command line (quotes and backslash escapes are supported). A custom spec containing `{prompt}` runs one-shot per prompt with `{prompt}` replaced by the prompt text; otherwise the process is long-lived and each prompt is written as a line to stdin. Vendor CLIs change flags frequently; these are the defaults this version ships, and any of them can be overridden with a custom command line.

### The allowlist is not enforced at session creation

The PWA's "New session" sheet offers a fixed picker (`sim`, `claude`, `codex`, `opencode`, `gemini`, `custom command…`), but that picker is **not a security boundary**:

- `--agent` on the CLI sets the default agent for new sessions only.
- `POST /api/sessions` accepts an `agent` string and a `cwd` from any authenticated client. The PWA's "Custom command…" field sends an arbitrary command line, and so can `curl` with the token. The session then runs that command.
- The working directory can be any existing directory the server process can access (absolute, relative to the default directory, or `~`-expanded).

In other words: **the token is the allowlist.** Anyone holding it can run arbitrary commands with your user's privileges, not just Claude or Codex. The built-in profiles exist for convenience and to get headless flags right, not to restrict what a token holder can do.

If you need a narrower blast radius, enforce it at the OS level: run pocketagent under a dedicated low-privilege user, in a container, VM or separate Windows account that can only see the repos and credentials you intend; don't rely on the agent picker.

### How prompts reach processes, and a Windows caveat

- **On macOS and Linux**, commands are spawned directly (`spawn(command, args)`), never through a shell, and the custom command line is tokenized by pocketagent's own parser. Shell metacharacters in a prompt have no special meaning because the prompt is not parsed by a shell: it goes to stdin, or as a single argv element for arg-one-shot profiles.
- **On Windows**, npm-installed CLIs are `.cmd` shims that require a shell, so every non-sim agent is started through `cmd.exe` with each argument wrapped and quoted by pocketagent. For **stdin-based profiles** (`claude`, `codex`, and long-lived custom agents), prompts are still written to stdin and never touch the command line. For **arg-one-shot profiles** (`opencode`, `gemini`, and custom specs containing `{prompt}`), the prompt becomes part of the `cmd.exe` command line. That is a residual sharp edge: a prompt containing a double quote can break out of argument quoting, and `%VAR%` references inside double quotes are expanded by `cmd.exe`. On Windows, prefer the stdin-based profiles (`claude`, `codex`) or custom agents without `{prompt}`, and avoid feeding untrusted text to the arg-one-shot profiles until this path is hardened.
- **Which binary runs** is resolved through your normal command lookup / `PATH` on Windows (`cmd.exe`) and at spawn time on POSIX. pocketagent does not pin binaries to absolute paths. Protect your `PATH` and installed global packages like you protect your shell.
- **Prompts in argv are visible to local processes.** For arg-one-shot profiles (`opencode`, `gemini`, and custom specs containing `{prompt}`), the prompt is passed as a command-line argument and is therefore briefly visible in the OS process list (Task Manager, `ps`, `/proc`) to other processes running as the same user or an administrator. Stdin-based profiles (`claude`, `codex`, long-lived custom agents) keep prompts out of argv. Don't put secrets in prompts if other local users share the machine.

### Environment and permissions

- Agents inherit the server's full environment, with `POCKETAGENT_SESSION_ID` added and `TERM=xterm-256color`, `COLORTERM=truecolor`, `FORCE_COLOR=1` set (`NO_COLOR` is removed) so ANSI output survives. Model API keys and any other environment secrets you launch `serve` with are visible to every agent and every custom command.
- Processes run as your user, with no privilege dropping, no seccomp/AppContainer sandbox and no PTY. To reduce exposure, launch pocketagent from a shell that has only the credentials the agent actually needs, and do not run it as Administrator/root.
- **There are no approval prompts.** pocketagent does not intercept or gate tool calls. Every built-in profile is configured for headless operation: `claude` uses `--permission-mode acceptEdits` (file edits auto-approved; other tools follow your Claude settings), `codex` runs with `--sandbox workspace-write`, `opencode` uses `--auto` (everything not explicitly denied is auto-approved), and `gemini` uses `--approval-mode auto_edit` with shell commands blocked. None of them ask pocketagent for permission. The phone shows you what happened; it does not ask "allow this command?". Review the Diff tab and use version control. If you need human-in-the-loop command approval, use the agent's own interactive interface in a different tool (or override the profile with a custom command line).

---

## 7. Session logs and secrets in output

### What is stored, and where

The state directory defaults to `<cwd>/.pocketagent` at the directory where you ran `serve` (or `--state-dir <dir>`):

| Path | Contents | Lifetime |
| --- | --- | --- |
| `server.json` | `pid`, `host`, `port`, **`token`**, `localUrl`, `primaryUrl`, `urls`, `publicUrl`, `startedAt`, `agent` | Created on start (mode `0600` on POSIX), removed on clean shutdown; stale after a crash. |
| `sessions/<id>.json` | Session metadata: name, cwd, agent spec, status, timestamps, exit code, prompt count, buffer settings | Until the session is deleted. |
| `sessions/<id>.jsonl` | **Full transcript**, one JSON object per line: prompts, stdout/stderr lines (`text` plus HTML-rendered `html`), system messages | Append-only; until the session is deleted. Not bounded by the in-memory ring buffer. |
| `sessions/<id>.diff` | Mock diff artifact for `sim` sessions | Until the session is deleted. Real git diffs are computed on request and are not written by pocketagent. |

- `pocketagent sessions` lists sessions from these metadata files; up to the last 2,000 transcript lines per session are reloaded into memory after a restart (configurable with `--max-buffer`).
- Deleting a session via `DELETE /api/sessions/:id` kills its process and removes all three files. Stopping a session does **not** delete anything. The PWA does not currently expose a delete button; use the API or remove files while the server is stopped.
- File modes: only `server.json` is explicitly created with mode `0600`. The `.pocketagent` directory, session metadata, transcripts and mock diffs are created with your process's default umask and `fs` defaults — on a typical Linux/macOS setup (umask `022`) that means `0755` directories and `0644` files, which other local users on the same machine may be able to read. On Windows, POSIX mode bits are not enforced; access follows the account's ACLs on the folder. If you are on a shared machine, run with `umask 077` (macOS/Linux) or place `--state-dir` in a private directory.
- **Cloud sync and git:** because the default state directory sits inside your project, OneDrive/Dropbox/iCloud sync clients and `git add -A` will happily pick up `.pocketagent/` — transcripts, diffs and (while running) the token in `server.json`. Add `.pocketagent/` to that project's `.gitignore` and avoid running from a cloud-synced folder unless you accept that exposure; `--state-dir` can move state elsewhere.

### Secrets in output: expect them

There is **no redaction or secret scanning** anywhere in the pipeline. The terminal, the SSE stream, the `.jsonl` log and the browser all receive exactly what the agent printed, and prompts are stored verbatim. Real agents routinely print:

- environment variables and config dumps (including API keys);
- `.env` contents and config files they read;
- HTTP requests and responses with bearer tokens or cookies;
- test fixtures with credentials, stack traces with paths and usernames;
- diffs that include secrets in added lines.

Treat `.pocketagent/sessions/` as sensitive as `~/.bash_history`, `~/.ssh` or an `.env` file. If a secret lands in a transcript, rotate the secret and delete the session's files; deleting the phone's browser data is not enough because the copy on the PC remains.

On the client side:

- The PWA keeps the token in `localStorage` (`pocketagent.token`). Transcripts are not written to `localStorage`; they live in page memory/DOM for the open session.
- The service worker caches only the static shell (`/`, manifest, icons). It explicitly skips `/api/*`, so transcripts, diffs and SSE responses are never cached for offline use.
- Anyone with the unlocked phone can read whatever is on screen and use the paired tab. Your phone lock screen is part of the threat model.

---

## 8. Web and PWA hardening

What the server does:

- **Security headers on every response:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy: camera=(), geolocation=()`.
- **CSP on the HTML shell:** `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'`. The `'unsafe-inline'` allowances are needed because the UI is embedded in the server binary; it means CSP would not block an injected inline script if an injection bug existed, which is why output handling matters.
- **Output handling:** terminal output is converted from ANSI to HTML by escaping `& < > " '` before adding only color `<span>`s; non-SGR escape sequences (cursor movement, OSC titles, etc.) are stripped. Prompts, system lines, names, metadata and diffs are inserted into the DOM with `textContent`, not HTML parsing.
- **No CORS:** no `Access-Control-Allow-Origin` headers are sent, so arbitrary websites cannot read API responses from your browser. `CORP: same-origin` blocks cross-origin embedding of responses.
- **Bearer tokens, not cookies:** there is no ambient credential a malicious page can ride via a cross-site form. A cross-site request without the token gets `401`. A request with the token requires reading `localStorage` from the pocketagent origin, which the same-origin policy prevents.
- **Body and size bounds:** request bodies are capped at 256 KB, prompts at 32,000 characters, diffs at 512 KB, in-memory output at 2,000 lines per session by default.
- **Content negotiation is fixed:** static routes are a closed switch (HTML, manifest, service worker, icons); there is no file server, no path traversal surface and no directory listing.
- **Session IDs** are 10 random hex characters, generated server-side. API lookups resolve against the in-memory session map, not by building filesystem paths from the raw URL.

Residual web risks to know:

- `'unsafe-inline'` in the CSP, as described above.
- No `Host` header allowlist; the API is protected by the token rather than by hostname checks.
- If you put pocketagent behind a reverse proxy you add, the proxy's TLS, auth and header handling become part of your security model. pocketagent never trusts `X-Forwarded-For` or similar headers.
- localStorage tokens are readable by any script running on the same origin. Don't serve anything else from that origin.
- The PWA's install prompt and service worker need a secure context: `https://` (Tailscale Serve or your own TLS proxy) or `http://localhost` on the PC itself.

---

## 9. Deployment recommendations

| Situation | Recommended setup |
| --- | --- |
| At the desk, same computer | Default: `pocketagent serve --agent <agent>`. Listens on `127.0.0.1:8787` only; `http://localhost:8787` is a secure context. |
| Couch on trusted home Wi-Fi, quick session | `--bind 192.168.x.x` (or `--host`), accepting that LAN traffic is plain HTTP. Stop the server when done. |
| Away from home, cellular, untrusted Wi-Fi | Tailscale: `--bind 100.x.y.z` for tailnet-only HTTP, or better `tailscale serve --bg 8787` + `--public-url https://<pc>.<tailnet>.ts.net` for HTTPS and an installable PWA. |
| Always-on home lab | Tailscale binding or Serve, run as a regular dedicated user, long random token via environment, ACL-limited tailnet, no port forwarding, no Funnel. |
| Public internet | **Never.** No port forwarding, no Tailscale Funnel, no public tunnels. |

Operational hygiene that matters more than any single flag:

1. **Run as a regular user** you are willing to let an agent act as. Not Administrator/root. Ideally a dedicated user, container or VM for experiments.
2. **Long random tokens.** Keep the default random token or supply 32+ random characters. Never use a short or reused `--token`.
3. **Keep the QR private.** Use `--no-qr` when screen sharing; don't screenshot the banner; clear terminal scrollback after pairing.
4. **Stop the server when you're done** (`Ctrl+C`). It removes `server.json`, ends the port and stops all child process trees. A stopped server cannot be attacked.
5. **Know what the agent can reach.** Launch from a shell with only the credentials the task needs, and keep secrets out of repositories agents run in.
6. **Review diffs, not just terminal output.** Agents run without approval prompts; the Diff tab and your VCS are your safety net.
7. **Treat `.pocketagent/` as secret.** Gitignore it, don't sync it, restrict permissions on shared hosts, delete old session files.
8. **Lock your phone.** A paired browser is a paired terminal.
9. **Harden Tailscale** if you use it: MFA on the Tailscale account, review devices, use ACLs on shared tailnets, disable key expiry only where you accept the risk.
10. **Keep Node.js and the agent CLIs updated**, and update pocketagent when a new version is published.

---

## 10. Known limitations and honest gaps

pocketagent 0.1.0 has not been through a third-party security audit. These are the limitations we know about and would rather state than hide:

- **No built-in TLS.** Plain HTTP unless you put Tailscale (WireGuard) or a TLS-terminating proxy (Tailscale Serve, Caddy, nginx) in front of it.
- **Token in query strings.** The QR URL and the SSE endpoint carry the token in the URL. That is fine inside WireGuard/TLS and risky on a sniffable LAN. The PWA strips the token from the address bar after load, but the initial request and SSE URLs still contain it.
- **Token = shell-equivalent authority.** Any token holder can spawn arbitrary custom commands and choose directories. There is no per-session allowlist, no read-only role, no per-device token.
- **Windows arg-one-shot quoting.** As described in §6, prompts passed as arguments through `cmd.exe` (OpenCode, Gemini, custom `{prompt}` specs) are not a hardened boundary against hostile prompt text. Use stdin-based profiles on Windows.
- **Default file modes for session state.** Only `server.json` is written `0600`; session logs and metadata rely on your umask/ACLs.
- **No secret redaction** in streams, transcripts or diffs.
- **Unbounded on-disk logs.** The in-memory buffer is capped at 2,000 lines, but `.jsonl` files grow until a session is deleted, and nothing expires automatically.
- **Single fixed-window rate limiter per IP.** No global cap, no SSE connection cap, shared bucket behind a loopback proxy, no lockout policy beyond 429s.
- **No interactive approval UI.** Built-in agent profiles are non-interactive by design: Claude Code auto-accepts edits, Codex runs in a workspace-write sandbox, OpenCode runs with `--auto`, and Gemini uses `auto_edit` (shell commands stay blocked). None of them ask pocketagent for approval.
- **No logout/revocation per device.** Rotation means restarting with a new token.
- **No built-in audit log** of API requests beyond what sessions record (prompts and stop actions appear in transcripts as prompt/system lines; list/diff/info reads are not logged).

None of these are reasons to avoid pocketagent on your own tailnet with a private token. They are reasons not to expose it to the internet, not to share the token, and not to run it as root.

---

## 11. Reporting a security issue

Please do not open a public issue containing exploit details, tokens or transcripts. Use the repository's private security advisory channel (GitHub **Security → Report a vulnerability**) or contact the maintainer directly, include the pocketagent version (`pocketagent --version`), your platform, reproduction steps and impact, and give reasonable time for a fix before disclosure.

---

**Related reading:** [TAILSCALE.md](TAILSCALE.md) for the recommended remote setup · [SHOWCASE.md](SHOWCASE.md) for how the pieces behave in a real session · [FAQ.md](FAQ.md) for quick answers.
