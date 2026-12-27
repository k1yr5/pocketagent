# Changelog

All notable changes to pocketagent are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Unit tests for the exported network helpers (`isTailscaleIp`, `isPrivateLanIp`, `isLoopbackHost`, `isWildcardHost`, `normalizePublicUrl`, `buildAccessUrls`) and the fixed-window `RateLimiter` in `test/network.test.ts`, plus loopback/wildcard bind-host classification for 127.0.0.0/8 and bracketed or expanded IPv6 forms. The suite is now 62 tests.

### Fixed

- `buildAccessUrls` now builds the local and pairing URLs from the bound loopback
  address when the server listens on a specific one (`--bind 127.0.0.2`, `::1`,
  `[::1]`). It used to emit `localhost` / `127.0.0.1` URLs, which the server was
  not listening on; `127.0.0.1` and `localhost` keep the friendly `localhost`
  pairing URL. The suite stays at 70 tests.
- `RateLimiter` now treats non-finite `max` / `windowMs` (`NaN`, `Infinity`) as the minimum
  1 request per 1 s window. Before, a NaN option made `allowed` false forever and returned
  `NaN` for `remaining` and `retryAfterSec`, which also leaked `NaN` into the rate-limit
  headers. The suite is now 70 tests.
- Session names (`POST /api/sessions` `name`, `--agent` custom labels) are now capped without
  cutting an emoji or other astral character in half. `sanitizeSessionName` and `customLabel`
  sliced at 80 / 24 UTF-16 code units, so a name with an emoji across that boundary ended in a
  lone high surrogate (U+FFFD in the dashboard, in `pocketagent sessions` and in the saved
  metadata). Both now use `truncateCodeUnits`, which drops the pair whole; ASCII names are
  unchanged. The suite is now 64 tests.
- `isLoopbackHost` only recognised `127.0.0.1`, so `--bind 127.0.0.2` (or `[::1]`, `0:0:0:0:0:0:0:1`, `::ffff:127.0.0.2`) was treated as a LAN address: the QR code pointed phones at a loopback-only URL and the "Phones cannot reach 127.0.0.1" note was dropped. Loopback detection now covers the whole 127.0.0.0/8 range and those IPv6 forms, and `isWildcardHost` accepts bracketed or expanded `::`.
- Agent names that also exist on `Object.prototype` (`--agent constructor`, `--agent __proto__`) now resolve as ordinary custom commands. They used to match inherited properties of `KNOWN_PROFILES` and crash with `TypeError: knownEntry.args is not iterable`.
- `truncateDiff` no longer splits a multi-byte UTF-8 character at the byte cap. On a long line without a newline, a cut that landed inside a character left a stray U+FFFD replacement character at the end of the truncated diff; the partial sequence is now dropped whole.
- `isTailscaleIp` and `isPrivateLanIp` now require four plain decimal octets in 0-255 instead of converting each part with `Number()`. Malformed strings such as `100.64.0.`, `100.0x40.0.1`, `10.0.0.999` or `010.0.0.1` no longer count as Tailscale or private LAN addresses.
- `launch/LAUNCH.md` now gives the test count as 59 in all three places; it still said 48 in the `--agent sim` bullet and 50 in the architecture sketch and the verification note.
- `ansiToHtml` consumes SGR 58 (underline color) parameters instead of re-reading them as SGR codes, so `\x1b[58;5;1m` no longer turns bold on and `\x1b[1;58;2;255;0;0m` no longer resets the style.
- `ansiToHtml` keeps ISO 8613-6 colon sub-parameters on their head SGR code: `\x1b[4:0m` turns underline off, `\x1b[4:1m` to `\x1b[4:5m` keep it on, and `38:5:n` / `38:2::r:g:b` colors no longer leak their arguments as separate SGR codes.
- The README links to the sibling projects `fleetdeck` and `sayclick` are now absolute URLs. GitHub had been clamping `../<repo>` to `/k1yr5/pocketagent/<repo>`, which 404ed.

## [0.1.0] - 2026-12-25

First public release. pocketagent turns a machine running Node.js into a remote control for coding-agent CLIs: a small HTTP server plus an installable PWA that pairs by QR code and streams the terminal live to a phone on the same LAN or tailnet.

### Added

**Server and CLI**

- `pocketagent serve` starts the HTTP server, prints a pairing QR code and shows the pairing URL, token and a security notice. Commands: `serve`, `pair`, `sessions [--json]`, `doctor [--json]`, plus `--help` and `--version`.
- Localhost-first binding: `127.0.0.1:8787` by default. Opt into LAN/tailnet exposure with `--host` (bind `0.0.0.0`) or `--bind <addr>` for one interface. `--public-url <url>` sets the URL placed in the QR code when running behind Tailscale Serve or another reverse proxy.
- `pocketagent pair` reads `.pocketagent/server.json` for a running instance and prints a fresh QR code, URL and token (`--no-qr`, `--json`, `--state-dir` supported).
- `pocketagent sessions` lists recorded sessions; `pocketagent doctor` checks Node.js, QR rendering, state-directory access, git, agent CLIs on `PATH`, port 8787 and available network interfaces.
- Options: `--port` (`0` picks a free port), `--agent`, `--cwd`, `--state-dir`, `--strip-ansi`, `--sim-delay`, `--idle-ms`, `--max-buffer`, `--no-qr`, `--token` (or `POCKETAGENT_TOKEN`) for a fixed token across restarts.
- REST API: `GET /api/health` (public), `GET /api/info`, `GET/POST /api/sessions`, `GET/DELETE /api/sessions/:id` (with `?since=`), `POST /api/sessions/:id/prompt`, `POST /api/sessions/:id/stop`, `GET /api/sessions/:id/diff` and `GET /api/sessions/:id/stream` (Server-Sent Events).
- Bearer-token authentication with constant-time comparison, accepted as `Authorization: Bearer <token>` or `?token=`. Tokens are random (24 bytes) per run unless a fixed token is configured.
- Per-IP fixed-window rate limiting for `/api/*` (180 requests per minute by default) with `X-RateLimit-*` headers and `429` + `Retry-After`; 256 KB JSON body limit; security headers including CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Resource-Policy` and `Permissions-Policy`.
- Session persistence under `.pocketagent/sessions/` (metadata JSON plus JSONL output log). Sessions reload after a restart, and a prompt that was running when the server stopped is marked `exited` with a system notice.

**Agents and sessions**

- Built-in `sim` demo agent (`--agent sim`, alias `echo`): streams a scripted, ANSI-coloured coding session with no API key or CLI install, and provides a mock diff for the Diff tab.
- Built-in command profiles for Claude Code (`claude -p --permission-mode acceptEdits`, prompt on stdin), Codex (`codex exec --sandbox workspace-write --skip-git-repo-check -`, prompt on stdin), OpenCode (`opencode run --auto {prompt}`) and Gemini CLI (`gemini --output-format text --approval-mode auto_edit --skip-trust -p {prompt}`).
- Custom agent command lines with quoted-token parsing, `{prompt}` argument substitution (one-shot per prompt) or stdin line delivery for long-lived interactive agents, with idle-based turn completion (`--idle-ms`).
- Session working directories (`--cwd`, per-session `cwd`, `~` expansion), optional raw ANSI stripping, and per-session output ring buffers (2,000 lines by default, `--max-buffer`).
- Prompt queue: prompts sent while an agent is working wait in order and drain automatically. **Stop** kills the active process tree (including `taskkill /T /F` on Windows), clears queued prompts and marks the session `stopped`.
- Diff view: `git diff HEAD` for sessions inside a git repository (with handling for repositories without commits and truncation of very large diffs at 512 KB), and a mock diff for sim sessions and non-git directories.

**PWA**

- Installable, zero-dependency single-page app served by the built-in server: pairing screen (token or full URL), session list with status and queue badges, live terminal with ANSI colours converted to sanitized HTML spans, prompt composer with pending/queued bubbles, Stop, Diff tab, connection pill (`live` / `reconnecting` / `offline`), session deep links (`#s=<session id>`), and a new-session sheet with agent picker and custom command input.
- Web app manifest (`PocketAgent`, standalone display, 192/512 px icons, maskable icon, dark theme `#070b11`) and a service worker (`pocketagent-shell-v1`) that caches the app shell for offline loading and never caches `/api/*`. An **Install** button uses `beforeinstallprompt` and an `appinstalled` toast confirms installation.
- SSE client that reconciles through REST (`?since=<lastSeq>`) before reconnecting, deduplicates lines by sequence number, backs off from 800 ms to 6 s, handles `deleted` and `shutdown` events, and resumes after backgrounded mobile tabs or server restarts. The server sends `retry: 2500`, replays missed lines from the ring buffer on `Last-Event-ID` or `?since=`, and sends a `: ping` heartbeat every 15 seconds.
- Mobile-first layout: dynamic viewport height, touch-friendly controls, coarse-pointer keyboard behaviour (Enter inserts a newline, Send submits), jump-to-latest button and reduced-motion support.

**Extras, documentation and community**

- `extras/agent-presets/`: JSON presets for Claude Code, Codex, OpenCode, Gemini CLI, Aider and the built-in sim, with `extras/README.md` explaining the schema and how each preset maps to an `--agent` spec.
- `extras/pwa-testing.md`: desktop device emulation, install-prompt checks, phone testing over Tailscale and SSE troubleshooting.
- Documentation: Tailscale setup (`docs/TAILSCALE.md`), security threat model (`docs/SECURITY.md`), showcase walkthrough (`docs/SHOWCASE.md`) and launch copy (`docs/PITCH.md`).
- Community files: issue forms for bug reports, agent adapter reports and feature requests; pull request template; Contributor Covenant 2.1 code of conduct; security policy; this changelog.

### Known limitations

- Headless one-shot agent runs cannot answer tool-approval prompts. The built-in profiles pass auto-approval flags; point them at a repository whose changes you can review and revert.
- Plain HTTP over a LAN or a direct Tailscale IP is not a secure browser context. The PWA works in a tab, but the service worker, offline shell and browser install prompt need HTTPS (for example through Tailscale Serve).
- The PWA does not send push notifications. Live updates pause while the mobile OS suspends the tab and resync when it returns.
- Aider is supported through a custom agent command and the extras preset, not as a built-in profile.
