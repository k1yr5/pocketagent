# how pocketagent compares

The remote-coding-agent space got crowded fast. That is good news for developers, and it means an honest comparison matters more than a feature checklist that flatters the home team.

This page compares pocketagent 0.1.0 (December 2026) with the tools you are most likely to weigh it against:

- **dsh-Go** (`CCCh1mneyyy/dsh-Go`) — a Flutter/Dart mobile and desktop client for DeepSeek Harness and other agents that can run an agent runtime on the phone itself or remote-control a computer.
- **t3code** (`pingdotgg/t3code`) — an open-source "control plane for coding agents" with desktop, web, iOS and Android clients, worktrees, diff review and one-button PRs.
- **SSH + tmux** — the classic: your own terminal session on the remote machine, reachable from any SSH client.
- **VS Code tunnels** (`code tunnel` / Remote Tunnels) — full VS Code in a browser or desktop client through Microsoft's dev tunnel relay.
- **Happy Coder-style tools** (`slopus/happy` and similar E2E-encrypted mobile clients) — native phone apps plus a CLI/desktop harness, paired by QR and synced through an encrypted relay.

> **Freshness warning:** all of these projects ship weekly. Star counts are from late December 2026. Cells marked **—** mean the detail was not verifiable from the public documentation we reviewed; check the project's current docs before deciding. Nothing here is a substitute for trying the tool on your own workflow.

---

## The matrix

| | **pocketagent** | **dsh-Go** | **t3code** | **SSH + tmux** | **VS Code tunnels** | **Happy Coder-style** |
| --- | --- | --- | --- | --- | --- | --- |
| **What it is** | Small self-hosted Node server + installable PWA | Native Flutter app + bundled runtime; remote control for a desktop | Control plane: desktop, web, iOS, Android apps driving agents on your machine | Remote shell + terminal multiplexer | VS Code remote in a browser via Microsoft's tunnel relay | Native mobile apps + CLI/desktop harness synced through an encrypted relay |
| **License** | MIT | AGPL-3.0 (`sdk/`, `examples/` MIT) | MIT | N/A (OpenSSH, tmux, your setup) | Proprietary VS Code + Microsoft service terms | MIT |
| **Community scale (Dec 2026)** | New project, v0.1.0 | ~75k GitHub stars | ~94k GitHub stars | Decades old | Huge (Microsoft) | Large open-source mobile client |
| **Install on the computer** | Clone the repo, `npm install && npm run build && npm link` (Node 20+; not on npm yet) | Download desktop app, or use phone-only; remote via SSH/DSH Remote | Desktop app or CLI (`t3`, `npx t3`); agents installed and logged in | OpenSSH server + tmux | VS Code + `code tunnel` | Mobile app + CLI wrapper (`happy claude`/`happy codex`) or Happy Desktop |
| **Phone client** | PWA in any modern browser; no app store | Native Android, iOS, HarmonyOS, Windows, macOS, Linux apps | Native iOS/Android apps, desktop apps, web | Any SSH client (Termius, Blink, JuiceSSH, browser) | Mobile browser at vscode.dev (not phone-first) | Native iOS/Android apps + web |
| **Account / sign-in** | None | Optional accounts for remote options; your own model keys | T3 Connect needs an account; LAN/Tailscale does not | SSH keys/passwords | Microsoft or GitHub account required | Account/device pairing; default cloud relay (can self-host) |
| **How traffic flows** | Direct HTTP + SSE between phone and PC; no relay | Local runtime on phone; or SSH / DSHarness Remote / desktop LAN gateway | Local network, Tailscale, or T3 Connect relay | Direct SSH (or via Tailscale/bastion) | Outbound tunnel to Microsoft relay | Outbound to Happy relay (cloud or self-hosted) |
| **Works on LAN with no internet** | Yes | Yes (local runtime and LAN gateway) | Yes | Yes | No (relay needs internet) | Only with a self-hosted relay on the LAN |
| **Works away from home out of the box** | Not by itself — pair with Tailscale or Serve | Yes via SSH or DSHarness Remote | Yes via T3 Connect | Not out of the box — port forward, DDNS or VPN | Yes via Microsoft relay | Yes via relay |
| **Tailscale support** | First-class (`--bind 100.x.y.z`, or `tailscale serve` + `--public-url`) | Possible through SSH; not a dedicated mode in the docs we read | Headline remote option | Works over Tailscale like any TCP service | Not needed; tunnel is the transport | Relay-first; desktop link can use Tailscale DERP relays |
| **Time to first prompt** | About a minute in sim mode | Install app + runtime or configure remote host | Install + agent login | Longest: sshd, keys, tmux config, mobile keyboard | Account + VS Code + tunnel | App + CLI/desktop + pairing |
| **Agents supported** | Claude Code, Codex, OpenCode, Gemini CLI, any custom command, built-in `sim` | DeepSeek Harness plus Claude Code, Codex, Antigravity, Gemini CLI, OpenCode, Qwen Code, Goose, Pi, custom ACP | Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, any ACP | Anything that runs in a shell | Anything that runs in the integrated terminal | Claude Code, Codex, Grok, Gemini and more via Happy Harness |
| **Built-in demo agent (no key)** | Yes — `sim` with mock diff | No demo agent advertised | No | No | No | No |
| **Interface style** | Terminal stream + queue + Stop + Diff + session list | Rich native chat, tool cards, official Web UI toggle, voice | Thread-based GUI with rich activity views | Real full-screen terminal (TUIs work) | Full IDE | Rich native chat, tool cards, voice |
| **Live terminal output** | Yes — ANSI-colored SSE stream, reconnect + replay | Yes (native chat + web UI) | Yes (thread activity) | Yes, raw TUI | Yes, in terminal panel | Yes, in chat-style UI |
| **Prompt queue while working** | Yes — FIFO queue with visible "Queued #N" rows; Stop clears it | Yes (steer or queue mid-run) | Yes — threads and hand-offs between agents | Manual (type ahead; no queue UI) | Manual | Yes |
| **Stop** | Yes — kills the whole process tree, clears queue | Yes (stop a turn) | — | Ctrl-C; process-tree behavior depends on setup | Terminal Ctrl-C | Yes (stop a turn) |
| **Diff view** | Yes — `git diff HEAD` (cap 512 KB) or sim mock diff; read-only | — | Yes — inline diff review, branches, worktrees | Manual `git diff` | Yes (Source Control / editor) | Yes — session files and Git changes |
| **Branches, worktrees, commit/push/PR** | No | No (not a headline feature) | Yes — per-thread worktrees, one-button commit/push/PR, draft/stack/amend PRs | Manual git | Via editor and extensions | No |
| **Human-in-the-loop permission prompts** | No — built-in profiles run headless (Claude `acceptEdits`, Codex workspace-write sandbox, OpenCode `--auto`, Gemini `auto_edit`); no Approve/Deny dialog; review the diff afterwards | Yes — tool approvals and questions | Yes — approve the next step from your phone | Agent TUI handles it | Agent TUI handles it | Yes — permission requests on the phone |
| **Push notifications** | No | — (native app; check docs) | — (native apps) | No | No | Yes |
| **Voice / plugins / extra surfaces** | No — deliberately small | Yes — voice, voice calls, plugin market, MCP, Agent Hive multi-agent map, 6 languages, optional phone automation | Rich multi-agent UI, model switching mid-thread | Whatever your terminal runs | Full extensions ecosystem | Voice, rich chat, analytics (can be disabled) |
| **Encryption** | No relay. WireGuard via Tailscale or TLS via Tailscale Serve / your proxy; **plain HTTP on LAN** | Encrypted LAN gateway; local runtime on device; SSH/remote channel security varies | Depends on transport (Tailscale/T3 Connect) | SSH encryption | TLS to Microsoft relay | End-to-end encrypted; relay stores ciphertext |
| **Auth model** | One bearer token per server run (192-bit random) + per-IP rate limit (180/min) | App accounts, SSH keys, device pairing | App/account auth; own agent credentials | SSH keys/passwords | Microsoft/GitHub account | Account keys + QR device pairing |
| **Safe default network binding** | **Yes — `127.0.0.1` by default; `--host` / `--bind` is explicit** | Gateway/app pairing | Server exposed via its remote options | sshd listens on the network once enabled | Outbound tunnel only | Outbound relay only |
| **Best for** | A fast, no-install remote that stays on your own network; demos; minimalists | An all-in-one native app, running agents on the phone, voice + plugins + agent teams | Power users and teams who want orchestration, worktrees and PRs across every device | People who want the real terminal and already live in tmux | Editing files and running terminals from another laptop | Zero-config remote over cellular with E2E encryption, push and approvals |

---

## Where pocketagent is honestly the right choice

- **You want zero install on the phone.** No App Store, Play Store, TestFlight or Flutter build — open a URL, optionally add it to the home screen. On iOS or Android, a PWA works on any modern browser.
- **You want the whole thing to stay on your own network.** pocketagent has no relay, no account and no cloud component. Your phone talks directly to your PC over your LAN or your tailnet, and the transcript files live in your project folder.
- **You want a tiny, auditable surface.** One Node process, about twenty small TypeScript source files and a single runtime dependency (`qrcode-terminal`). If you want to read the whole server before trusting it with a token, you can do it in an afternoon.
- **You want to see the loop before wiring up an agent.** `pocketagent serve --agent sim` streams a scripted ANSI session and writes a mock diff with no API key and no risk to your files.
- **You like localhost-first defaults.** The server refuses to be reachable from the network until you explicitly pass `--host` or `--bind`, and it prints the URL, token and warnings plainly.
- **You mostly need four things from the couch:** watch the terminal, queue the next prompt, hit Stop, look at the diff.

## Where pocketagent is honestly weaker

- **No native app, push notifications or background alerts.** You find out the agent finished when you look at the tab. Rich tools notify your phone.
- **No permission-prompt UI.** The built-in Claude Code, Codex, OpenCode and Gemini profiles run headless with non-interactive approval settings (Claude Code auto-accepts edits, Codex uses a workspace-write sandbox, OpenCode runs `--auto`, Gemini uses `auto_edit` with shell commands blocked). If you want to approve each step from your phone, use dsh-Go, t3code, a Happy-style client, or wire up your own interactive custom agent.
- **No git workflow.** The Diff tab reads `git diff HEAD`; it does not create branches, worktrees, commits or pull requests. t3code and VS Code are far ahead here.
- **No rich chat, voice, plugins or multi-agent orchestration.** It is a terminal stream with a queue, not a chat product. dsh-Go, t3code and Happy are much richer.
- **Plain HTTP on LAN.** There is no built-in TLS. On LAN you rely on WireGuard via Tailscale (`--bind 100.x`) or Tailscale Serve for HTTPS; anything else needs your own reverse proxy. Happy's E2E relay model is stronger for hostile networks by default.
- **Single-user, single-token.** No accounts, roles, per-device revocation or audit log. Suited to one developer's devices.
- **Windows quoting sharp edge.** Arg-one-shot profiles on Windows pass prompts through `cmd.exe`; prefer stdin profiles there (see [SECURITY.md](SECURITY.md) §6).
- **Young project.** dsh-Go and t3code have enormous communities and nightly iteration; pocketagent 0.1.0 is intentionally small and has not had a security audit.

## Which should you pick?

| If you want… | Pick |
| --- | --- |
| To try remote agent control in one minute, with no install and no key | **pocketagent** (`--agent sim`) |
| A self-hosted PWA with a tiny, readable codebase and localhost-first security posture | **pocketagent** |
| A polished native app that can also run agents on the phone itself, with voice and plugins | **dsh-Go** |
| Team-grade orchestration: worktrees, PRs, model switching, apps on every platform | **t3code** |
| End-to-end encrypted sync over cellular, push notifications, approval prompts, zero network config | **Happy Coder-style tools** |
| The real full-screen terminal and nothing but | **SSH + tmux** (over Tailscale) |
| A full IDE on a remote machine from a laptop browser | **VS Code tunnels** |

They can coexist. A common setup in December 2026 is t3code or Happy for daily orchestration plus pocketagent as the lightweight tab you open on the couch when you only want to see the stream, drop a queued prompt, hit Stop, and check the diff.

---

## What pocketagent would happily steal from each

- **From dsh-Go:** the native-app polish, on-device runtime and voice input. A phone-first experience with zero browser chrome is clearly what a lot of people want.
- **From t3code:** diff review with per-file staging and a "commit from phone" button would make the Diff tab far more useful once a task is done.
- **From Happy Coder-style tools:** encrypted transport with zero network thinking. pocketagent's answer today is "use Tailscale"; a relay-free encrypted pairing channel would be a real upgrade for hostile Wi-Fi.
- **From SSH + tmux:** a proper full-screen TUI view. Today pocketagent streams lines; it does not render interactive terminal UIs, so `vim`, `htop` or an agent's TUI mode will look wrong. For those, use a real terminal.
- **From VS Code tunnels:** discoverability. A one-click "open this repo" experience from the phone or desktop is smoother than typing working directories.

---

## Sources (reviewed 24–25 December 2026)

- dsh-Go: [github.com/CCCh1mneyyy/dsh-Go](https://github.com/CCCh1mneyyy/dsh-Go) — features, platforms, license and star count.
- t3code: [github.com/pingdotgg/t3code](https://github.com/pingdotgg/t3code) and [t3.codes](https://t3.codes) — README, agent list, worktrees/PR flow, remote options, license.
- Happy: [happy.engineering](https://happy.engineering) and [github.com/slopus/happy](https://github.com/slopus/happy) — relay architecture, E2E encryption, self-hosting, push notifications, CLI/desktop status.
- VS Code Remote Tunnels: Microsoft's `code tunnel` documentation.
- SSH and tmux: general behavior of OpenSSH and tmux.

Star counts and feature lists change quickly; if you are reading this later, verify against each project's current documentation.
