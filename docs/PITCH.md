# pitch kit

Copy you can paste into a launch post, a README, a newsletter, or a reply thread. Everything here is English, self-hosted friendly, and free of claims pocketagent cannot back up.

The one line that matters: **Your agent is at the desk. You are on the couch.**

---

## 10 taglines

| # | Tagline | Best for |
| --- | --- | --- |
| 1 | **Your agent is at the desk. You are on the couch.** | Default. README, banner, OG image, launch title. |
| 2 | **Scan a QR. Ship from the sofa.** | Short social posts, sticker-sized placements. |
| 3 | **SSH into your agents without the SSH.** | Developers who equate remote control with tmux and key files. |
| 4 | **Remote control for coding agents, minus the app store.** | PWA and "no install" angles. |
| 5 | **No account. No relay. No open ports. Just a token and a tab.** | Privacy and self-hosting audiences. |
| 6 | **Walk away from the keyboard, not from the agent.** | Couch, coffee, commute, and "waiting for tests" stories. |
| 7 | **Your terminal, folded into your pocket.** | Design-forward posts and image captions. |
| 8 | **From desk to couch in one scan.** | Demo intros and short video captions. |
| 9 | **Let the agent cook. You bring the phone.** | Informal, meme-literate developer feeds. |
| 10 | **Self-hosted. Localhost-first. Tailscale-ready. Couch-approved.** | One-line summaries and meta descriptions. |

---

## 3 blurbs (280 characters or fewer)

### 1. Launch post blurb

> pocketagent turns any Node machine into a remote for your coding agents. Scan a QR, watch the live terminal, queue prompts, hit Stop and review diffs from your phone. Self-hosted, localhost by default, Tailscale-ready — and sim mode needs zero setup.

### 2. GitHub repository description

> Self-hosted remote control for coding agents: a Node server + installable PWA with QR pairing, live SSE terminal, prompt queue, Stop and diff view for Claude Code, Codex, OpenCode, Gemini, custom CLIs, or the built-in sim.

### 3. Directory and newsletter blurb

> No app store, no account, no open ports. Run pocketagent on your desktop, scan the QR, and drive your coding agent from the couch over LAN or Tailscale. Bring your own CLI and subscription; the token stays on your devices.

---

## Boilerplate for press and submissions

pocketagent is an open-source (MIT), self-hosted Node.js server and installable Progressive Web App that puts coding-agent CLIs — Claude Code, Codex, OpenCode, Gemini, custom commands, and a built-in demo agent called sim — under your thumb from a phone on the same LAN or tailnet. It pairs by QR code, streams the terminal live over Server-Sent Events, queues prompts, stops runaway processes and shows the resulting diff. It requires no account, no app store and no cloud relay. It binds to localhost by default, opts into LAN exposure with `--host`, and is designed to be used away from home over Tailscale.

---

## Talking points that hold up in a reply thread

- **The problem is not "no mobile app for Claude Code".** It is that the last twenty minutes of a task are usually watching tests run, approving one more small step, or hitting Stop. pocketagent makes those twenty minutes couch-shaped.
- **Sim mode is the first-run experience.** `pocketagent serve --agent sim` needs no API key and no agent CLI. It streams a scripted session and produces a mock diff, so anyone can see the whole loop in under a minute before wiring up a real agent.
- **Self-hosted means honest plumbing.** Your machine runs a small Node server; your phone opens a tab. Nothing is relayed through a vendor. The trade-off is that LAN mode is plain HTTP, so the docs point you at Tailscale for anything outside a network you trust.
- **Localhost-first is a feature.** The default bind address is `127.0.0.1`. Putting the server on your network is an explicit `--host` decision, not a surprise.
- **Own your agent choices.** pocketagent ships profiles for Claude Code, Codex, OpenCode and Gemini, and accepts a custom command line. It never resells tokens and does not care which subscription you use.

---

## What not to say

Do not claim end-to-end encryption or a relay network: pocketagent connects your phone directly to your machine and authenticates with a bearer token. Do not claim it is safe on public Wi-Fi in LAN mode: it is plain HTTP there. Do not call it a full IDE or an orchestration platform: it is a focused remote for the terminal, the queue, Stop and the diff.

---

## Asset pairings

- **Banner:** `assets/banner.svg` — 1280×320 matte charcoal banner with the mint prompt mark, wordmark, "Your coding agents in your pocket.", the `pocketagent serve` command and a terminal preview.
- **Social preview:** `assets/social-preview.svg` — 1280×640 card with the wordmark, the two-line couch tagline, product summary, terminal + QR pairing block and footer.
- **Logo lockup:** `assets/logo.svg` — prompt mark, wordmark and "Your coding agents in your pocket." on matte charcoal.
- **Phone mockup:** `assets/phone-frame.svg` — standalone charcoal/mint phone view of a sim session with a queued prompt and composer.
