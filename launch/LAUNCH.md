# pocketagent launch kit

Everything here is a draft for humans to post from their own accounts. Read each
community's rules before posting, disclose that you built it, never ask for
upvotes or coordinate votes, and never share your access token or QR code.
Replace `<repo-url>` with the published repository URL and attach
`assets/social-preview.svg` / a 15-second screen recording where the platform
allows it.

The honest hook: **your coding agents are at the desk; you are on the couch.**
December 2026's dsh-Go (+18.8k stars/month, 75k total) and t3code (+9k/month)
wave made terminal agents mainstream. pocketagent is the small, self-hosted
remote control for the ones people already run.

---

## 5 title hooks

1. **Your agent is at the desk. You are on the couch.**
2. **I built a QR-code remote for Claude Code, Codex and friends — no cloud, no SSH.**
3. **pocketagent: control Claude Code, Codex, OpenCode or Gemini CLI from your phone over LAN or Tailscale.**
4. **The terminal-agent wave forgot about the couch.**
5. **One `serve`, one QR scan, zero cloud: your coding agents in your pocket.**

Short alt-hooks for X/socials:

- "Stop walking back to your desk to check on your agent."
- "SSH on a phone is pain. This is a QR code and a PWA."
- "192 bits of token, zero bytes of telemetry."

---

## Show HN

**Title:** Show HN: Pocketagent – control Claude Code or Codex from your phone over Tailscale

**URL:** `<repo-url>`

**Text (first comment):**

Hi HN — I kept walking back to my desk to check whether a coding agent had finished, or to unblock it with a one-line prompt. Hosted dashboards want my repo and API keys; SSH clients on a phone are miserable for long prompts and streaming logs. So I built pocketagent.

It is one Node server on your PC, a QR code, and an installable PWA on your phone:

- `pocketagent serve --agent claude` wraps the CLI you already installed and authenticated. No API keys, no proxy, no cloud account. Also ships profiles for Codex, OpenCode, Gemini CLI, and any custom command (`--agent "cmd --args"`).
- Scan the QR to open the PWA: live ANSI-colored terminal stream over SSE, prompt box with a sequential queue, session history, diff tab (real `git diff` in a repo, mock diff otherwise), and a big Stop button that tree-kills the process.
- `--agent sim` is a built-in demo agent. It streams a scripted coding session with ANSI colors and writes a fake diff, so you can try the whole thing in 30 seconds without installing or paying for any agent CLI. `npm test` runs 48 tests including real child-process fixtures.
- Architecture is deliberately boring: Node 20+, pure `http` + SSE + `crypto`, zero native modules, **one** runtime dependency (`qrcode-terminal`), and the whole PWA is a single embedded HTML/CSS/JS file with no CDN. Icons are generated as PNGs in TypeScript.

Security defaults, because this thing controls agents that can edit files: a random 192-bit token per `serve` (constant-time compare), localhost-only binding unless you pass `--host`, per-IP rate limiting, strict CSP, no-referrer, ANSI output escaped before spans are built. For phone installs and offline shell, I recommend Tailscale Serve (`--public-url https://…`) — it stays on loopback and gives you HTTPS. `pocketagent pair` prints the QR again from `.pocketagent/server.json`; `doctor` checks your CLIs and network.

What is NOT done: vendor CLIs are not exercised in CI (flags drift fast, every profile is overridable, `extras/` has presets and drift notes); no push notifications, voice input or E2E relay yet — those are in the README roadmap.

Try the demo:

```sh
git clone <repo-url> && cd pocketagent
npm install && npm run build && npm link
pocketagent serve --agent sim
```

I would love feedback on: completion detection for long-lived interactive agents (one-shot profiles are exact; interactive uses a quiet window), which agent profile to harden next, and whether the phone layout is missing anything you would need on a real job hunt... I mean refactor.

---

## X / Twitter thread

**1/**

Your agent is at the desk.

You are on the couch.

pocketagent: one `serve` on your PC, scan a QR, control Claude Code / Codex / OpenCode / Gemini CLI from your phone.

No cloud. No API keys. 1 runtime dep. 🧵

*(attach `assets/social-preview.svg` or a 15s screen recording)*

**2/**

Hosted agent dashboards want your repo and your keys.

SSH from a phone is a keyboard nightmare for long prompts and streaming output.

The agent CLIs already live on your PC. They just need a remote control. 👇

**3/**

`pocketagent serve --agent claude`

Scan the QR → installable PWA:
• live ANSI terminal stream (SSE)
• chat-like prompt queue
• session history
• diff tab (`git diff` in a repo)
• working pulse + Stop that tree-kills the process

**4/**

Try it with zero setup: `--agent sim` streams a scripted coding session with colors and writes a fake diff. No key, no network, no agent installed. The whole product is demo-able on a plane.

Real agents work too — or wrap anything: `--agent "node examples/line-bot.mjs"`.

**5/**

Under the hood, boring on purpose:

• Node 20+, strict TS, pure `http` + SSE + `crypto`
• 1 runtime dependency
• single embedded HTML PWA, zero CDN
• PNG icons generated in pure TS (zlib + CRC32)
• 50 `node:test` tests incl. real child processes

**6/**

Security defaults matter when the thing can run commands:

🔑 random 192-bit token in the QR, constant-time compare
🏠 binds 127.0.0.1 by default; `--host` is opt-in
🛡️ per-IP rate limit, CSP, no-referrer, sanitized ANSI→HTML
📱 Tailscale Serve + `--public-url` = HTTPS + installable PWA

**7/**

Why now: dsh-Go (+18.8k stars/mo, 75k total) and t3code (+9k/mo) made terminal agents mainstream in Dec 2026. The bottleneck moved from "which agent?" to "I'm not at my desk."

pocketagent is the remote control in your pocket.

⭐ `<repo-url>`
Feedback + agent reports welcome.

---

## Reddit — r/ClaudeAI

**Title:** I built a self-hosted remote for Claude Code so I can prompt and watch it from my phone (no cloud, no API keys)

**Flair:** check the subreddit's project/showcase flair and self-promotion rules before posting.

**Body:**

I use Claude Code for long refactors and kept getting up to check tests or nudge it with the next instruction. I didn't want a hosted dashboard holding my repo or keys, so I built **pocketagent** — a small self-hosted server on my PC plus a mobile PWA.

**I built this and it's free/MIT; no signup, no telemetry, no affiliate links.**

How it works with Claude Code:

```sh
pocketagent serve --agent claude
```

- It runs `claude -p --permission-mode acceptEdits` headless, writes your prompt to stdin, streams stdout/stderr to your phone, and the next prompt starts a fresh run. You can override the command with `--agent "claude -p --your-flags"` if you use different permission settings or model flags.
- Scan the QR from the terminal. The PWA gives you a live colored terminal, right-aligned prompt bubbles, a prompt queue, session history, a Diff tab (`git diff` in your repo), and a Stop button that kills the process tree.
- If it's a git repo, Diff shows the real `git diff HEAD`; outside a repo it shows a mock diff.

Trying it without Claude installed: `pocketagent serve --agent sim` runs a built-in demo agent that streams a scripted coding session and writes a fake diff. That's also how CI tests it.

Pairing/security: random 192-bit token in the QR, localhost binding by default; `--host` exposes on LAN/Tailscale, or keep it on loopback and use `tailscale serve` + `--public-url` for HTTPS (which is what makes "install to home screen" and the offline shell work on Android/iOS).

Honest caveats:

- I could only automate tests against the built-in sim and custom process fixtures; Claude Code flags change over time. `pocketagent doctor` shows what's on your PATH, and every profile is overridable. `extras/agent-presets/claude.json` tracks a tested invocation.
- Auto-accepting edits (`acceptEdits`) is my choice for headless use — if you want approval prompts, use a different permission mode and tell me what works for you.
- No push notifications yet when a long run finishes (on the roadmap).

Quick start:

```sh
git clone <repo-url> && cd pocketagent
npm install && npm run build && npm link
pocketagent serve --agent sim   # then --agent claude
```

I'd genuinely like to know: what flags/mode do you run Claude Code with non-interactively, and what would you want the phone UI to show for tool calls? Repo: `<repo-url>`.

---

## Reddit — r/selfhosted

**Title:** pocketagent — self-hosted remote control for CLI coding agents (single Node server + installable PWA, 1 runtime dep, localhost by default)

**Flair:** check the subreddit's self-hosting/project rules first.

**Body:**

**Disclosure: I built this. MIT, free, no hosted service, no telemetry, no referral links.**

pocketagent lets you control terminal coding agents (Claude Code, Codex, OpenCode, Gemini CLI, or any command) from your phone, without exposing a cloud dashboard or SSH.

**What's in the box**

- One Node 20+ process: `pocketagent serve`. Pure `http` + Server-Sent Events + `crypto`; runtime dependency is only `qrcode-terminal`. No native modules, no Electron, no Docker requirement (though it's easy to wrap).
- Installable PWA in a single embedded HTML file with no CDN: session list, new-session sheet, live ANSI stream, prompt queue, diff tab, Stop button, working pulse, auto-reconnecting SSE.
- Manifest + service worker + PNG icons generated at runtime by TypeScript (pure zlib PNG encoder). Offline shell caches `/`, manifest and icons; never caches `/api/`.
- State lives in `.pocketagent/`: `server.json` (for `pocketagent pair`), `sessions/<id>.json`, append-only `<id>.jsonl` logs, and `<id>.diff` for the demo agent. Ring buffer is 2000 lines per session, full log stays on disk.
- `pocketagent doctor` checks Node, git, agent binaries, port 8787, state dir and prints LAN/Tailscale interfaces.
- Built-in `--agent sim`: no agent CLI or API key needed to demo. Streams scripted output with delays and writes a mock diff.

**Deployment model / security**

- Binds `127.0.0.1:8787` by default. `--host` opts into `0.0.0.0`; `--public-url https://…` only changes the QR/printed URL.
- Recommended phone setup is `tailscale serve --bg 8787` + `pocketagent serve --public-url https://<machine>.<tailnet>.ts.net`. Server stays on loopback, TLS terminates at Tailscale, tailnet-only, and you get HTTPS so the PWA is actually installable (service workers don't run on plain HTTP LAN origins). Guide in `examples/tailscale-serve.md`.
- Auth: random 192-bit token per run (or `POCKETAGENT_TOKEN`), `Authorization: Bearer` or `?token=` (needed for EventSource), SHA-256 + `timingSafeEqual` comparison. Every `/api/*` route except `/api/health` requires it.
- Per-IP fixed-window rate limit on `/api/*` (180/min default) with 429 + `Retry-After`. Static shell exempt. Socket IP, no proxy-header trust.
- CSP, no-referrer, nosniff, no frame embedding, no CORS. No TLS in the box — put Tailscale Serve or another reverse proxy in front.
- Be aware: the token gives full control of agents running as your user. Session logs/prompts are stored unencrypted on disk. It's a single-user LAN/tailnet tool, not multi-tenant.
- Sample systemd user unit: `examples/pocketagent.service`.

**Try it**

```sh
git clone <repo-url> && cd pocketagent
npm install && npm run build && npm link
pocketagent doctor
pocketagent serve --agent sim
```

Tests: 50 `node:test` tests (`npm test`) including real child processes, SSE replay, auth, rate limiting, diff and the HTTP API on an ephemeral port. Not tested in CI: actual vendor CLIs, real mobile PWA install, real Tailscale TLS.

Feedback from self-hosters especially welcome on: auth/rate-limit design, what would make it fit your setup (reverse proxy headers? basic auth? container image?), and what to tackle next — push notifications, E2E relay, voice input are on the roadmap. Repo: `<repo-url>`.

---

## Reddit — r/LocalLLaMA

**Title:** pocketagent: remote-control local CLI coding agents from your phone over LAN/Tailscale — local-first, no cloud, demo works with zero models installed

**Flair:** check rules (many subs restrict self-promo to certain days/flairs).

**Body:**

**I built this; MIT, no hosted service, no telemetry, no API keys of its own.**

Most of us run coding agents on a local box with CLI wrappers (Claude Code, Codex, OpenCode, Gemini CLI, or homegrown scripts talking to local models). pocketagent is a thin local remote control for those CLIs: one Node server on the machine, scan a QR, get a mobile PWA with a live terminal stream, prompt queue, session history, diff view and Stop.

- **Local-only by default.** Binds `127.0.0.1:8787`. For phone access use `tailscale serve --bg 8787` + `pocketagent serve --public-url https://…` (HTTPS, tailnet only, server stays on loopback), or `--host` for trusted LAN/Tailscale IPs.
- **Bring any CLI agent.** `--agent "cmd --args"` runs a long-lived process and writes each prompt as a line on stdin; `--agent "cmd \"{prompt}\""` runs one-shot per prompt with argv substitution. So if your local model is wrapped by a script/CLI, it plugs straight in. Presets for common agents are in `extras/agent-presets/`.
- **No model needed to try it.** `pocketagent serve --agent sim` streams a scripted ANSI-colored session with delays and writes a mock diff — the whole flow works offline.
- **Diff tab** runs `git diff HEAD` in the session's repo (or shows a mock diff outside a repo / for sim).
- **Lightweight:** Node 20+, strict TypeScript, pure `http` + SSE + `crypto`, one runtime dependency (`qrcode-terminal`), single embedded PWA with zero CDN.
- **Security:** random 192-bit token in the QR with constant-time compare, per-IP rate limit, CSP/no-referrer, ANSI output escaped into spans. Token holders can control agents as your user — single-user tool, logs are unencrypted on disk.

Quick start:

```sh
git clone <repo-url> && cd pocketagent
npm install && npm run build && npm link
pocketagent serve --agent sim
# then e.g. pocketagent serve --agent "node examples/line-bot.mjs"
```

Honest limitations: completion for persistent interactive commands is a quiet-window heuristic (`--idle-ms`, default 4s) — not token-level parsing; only sim and custom process fixtures are automated in CI; vendor CLI flags drift; no voice/push/E2E yet. Roadmap is in the README.

If you run a local model CLI/wrapper, what invocation would you want as a preset? Repo: `<repo-url>`.

---

## Launch checklist

- [ ] `npm test` and `npm run build` are green; paste the exact results into the launch notes.
- [ ] `npm pack --dry-run` contains only `dist/src`, README, LICENSE (plus package metadata) — no `.pocketagent/`, no test fixtures, no tokens.
- [ ] GitHub repo has description ("Your coding agents in your pocket…"), topics (`claude-code`, `codex`, `opencode`, `gemini-cli`, `pwa`, `tailscale`, `self-hosted`), and the social preview from `assets/social-preview.svg`.
- [ ] Record a 15–30 s GIF: `serve --agent sim` → QR → phone PWA → prompt → colored stream → Diff tab → Stop.
- [ ] Pin an issue: "Post your `pocketagent doctor` output (redact tokens) + your agent CLI version."
- [ ] Verify quickstart on a clean clone (no global cache, fresh `npm install`).
- [ ] Post Show HN first (Tuesday–Thursday morning US time tends to work), then X thread, then one Reddit community per day. Tailor each; don't cross-post the same text.
- [ ] Add disclosure lines ("I built this, MIT, no signup") to every post and reply.
- [ ] Reply to technical questions with specifics; collect "agent CLI + flags that worked" into `extras/agent-presets/` and the README table.
- [ ] Never DM people asking for stars, never use vote rings, never post tokens or QR screenshots that contain real tokens.
- [ ] Fix the top three pieces of feedback in public, and mention them in the next update.
