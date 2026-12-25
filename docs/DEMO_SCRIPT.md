# 45-second demo script

**Title:** *Your agent is at the desk. You are on the couch.*
**Format:** Vertical or 16:9 screen capture of the PC terminal + mirrored phone (scrcpy on Android, or a phone on a stand filmed close-up). 1920×1080 at 30 fps, or 1080×1920 for Shorts/Reels/TikTok.
**Goal:** In 45 seconds, show the whole loop with zero setup: one command, one QR scan, a live sim session, a queued follow-up, Stop, the Diff tab and the result — then the install line.

No API key, no Claude/Codex install, no editing tricks beyond trimming typing pauses. Everything shown is real pocketagent 0.1.0 behavior in sim mode.

---

## Before you hit record

1. **Install from source:** pocketagent is not on npm yet. Clone the repository, then run `npm install`, `npm run build`, and `npm link` (Node 20+). That puts `pocketagent` on your `PATH`; `pocketagent doctor` confirms you're ready.
2. **Network:** Tailscale on the PC and phone (recommended; `--bind 100.x.y.z`). On a trusted home Wi-Fi network, `--host` works identically for this demo. Have the exact Tailscale IP handy from `tailscale ip -4`.
3. **Clean slate:** delete or move any old `.pocketagent` folder in the demo directory so the phone starts on "No sessions yet". Use an empty folder, e.g. `mkdir C:\demo\acme-api; cd C:\demo\acme-api`.
4. **Phone:** install nothing; open Chrome/Safari and clear site data for the pocketagent origin so the QR scan is a genuine first pairing (optional — you can also pre-pair and skip the scan).
5. **Mirror the phone to the PC** with `scrcpy --window-title pocketagent --stay-awake` (Android) so one recording captures the terminal and phone together. Keyboard input through scrcpy makes typing instant and clean. On iPhone, use QuickTime Player → File → New Movie Recording, or film the phone on a stand.
6. **Terminal setup:** dark theme, large font (16–18 pt), clean prompt (no secrets in `env`), window sized so the banner and QR code fit without scrolling. Clear the screen before recording.
7. **Phone setup:** notifications off / Do Not Disturb on, brightness high, auto-rotate locked, home screen clean. Keep the QR code out of frame when you cut to social clips unless you blur it afterwards (it contains a live token).
8. **Dry run once** with the exact command below. The sim run takes about 7.7 seconds at `--sim-delay 450`, which is what the timing assumes.

**Command you will run on camera:**

```powershell
pocketagent serve --agent sim --sim-delay 450 --bind 100.x.y.z
```

Replace `100.x.y.z` with your Tailscale IP (`--host` instead of `--bind …` works on trusted LAN).

**Note on the banner art:** `assets/banner.svg` shows `npx pocketagent serve`. pocketagent is not published to npm yet, so on camera and in your captions use the source install (`npm install && npm run build && npm link`). If the package is published before you record, put the `npx` line back in the end card.

**Text you will type on the phone:**

- Session name: `greet: excited option`
- Prompt 1: `Add an excited option to greet() and cover it with tests.`
- Prompt 2 (while prompt 1 runs): `Now add a changelog entry for the new option.`

---

## Shot list (45.0 seconds)

| Time | Visual | Action on screen | Caption / voiceover |
| --- | --- | --- | --- |
| **0:00–0:04** | Hook card: `assets/banner.svg` (matte charcoal banner with the mint prompt mark, wordmark, command block and terminal preview), subtle zoom-in; optionally overlay the couch tagline. | Cut to banner. | **VO:** "Your agent is at the desk. You are on the couch." **Caption:** *pocketagent — remote control for coding agents.* |
| **0:04–0:09** | PC terminal, dark, large font. | Type and run `pocketagent serve --agent sim --sim-delay 450 --bind 100.x.y.z`. Banner appears with agent, workdir, **QR code**, URL and token. Hold 2 seconds on the QR. | **Caption:** *One command. One QR code. No app, no account.* |
| **0:09–0:13** | Cut to mirrored phone (use `assets/phone-frame.svg` as an overlay/background if you like). | Camera app scans the QR → Chrome opens `http://100.x.y.z:8787/?token=…` → URL bar visibly drops `?token=…` → Sessions screen shows **No sessions yet**. | **Caption:** *Scan. Paired. The token is saved and stripped from the URL.* |
| **0:13–0:16** | Phone: Sessions screen → bottom sheet. | Tap **+ New session**. The sheet already shows **Sim · built-in demo (no key needed)**. Type name `greet: excited option`. Tap **Start agent**. Session view opens (`ready`). | **Caption:** *Sim mode: zero setup, zero API key.* |
| **0:16–0:21** | Phone: session terminal. | Paste/type prompt 1 and tap **Send**. Bubble appears; pill flips to **working**; ANSI-colored sim lines stream in: *Reading prompt… Exploring repository… Update(src/greeting.ts)…* | **Caption:** *Live terminal over SSE — colors, reconnect, replay.* |
| **0:21–0:24** | Stream still flowing (it runs ~7.7 s total). | Type prompt 2 and tap **Send**. Composer clears; pending row appears above it: **`Queued #1 · Now add a changelog entry for the new option.`**; pill becomes **working · 1 queued**. | **Caption:** *Queue the follow-up while it works.* **VO/caption:** *When the first task ends, the queued follow-up runs next.* |
| **0:24–0:27** | Terminal finishes: *Bash(npm test) → ✓ 14 passed → ✔ Done — 2 files changed, +12 −3*. | Queue promotes prompt 2 automatically: its bubble appears and the second sim run starts streaming. Hold ~1.5 s. | **Caption:** *Queue drains itself, first in, first out.* |
| **0:27–0:30** | Second run mid-stream. | Tap **Stop** (top right). Stream halts instantly; terminal shows **`■ Stopped by user.`**; pill flips to **stopped**; toast **Stopped**. Stop button disables. | **Caption:** *Stop kills the process tree and clears the queue.* **VO:** "One tap. Done." |
| **0:30–0:34** | Phone: tap **Diff** tab. | Pill reads **`mock diff · 2 files`**. Colored unified diff reveals `GreetOptions`, the trim fallback and the new tests. Slow scroll of two or three added lines. Tap **Refresh** once if it looks good. | **Caption:** *Check the diff from the couch. Real agents show `git diff`.* |
| **0:34–0:38** | Tap the **>_ pocketagent** brand to return to Sessions. | One card: **`greet: excited option`**, meta `sim · C:\demo\acme-api · just now`, pill **stopped** (the first run finished on its own; the queued second run is the one you stopped). Hold on the card. | **Caption:** *Result, status and transcript — saved on your machine.* |
| **0:38–0:41** | PC terminal. | Run `pocketagent sessions` (or show `.pocketagent/sessions/`). The table lists the session; cut to the `.jsonl` file for one beat. | **Caption:** *Transcripts live in `.pocketagent/` on your PC. No cloud.* |
| **0:41–0:45** | End card: `assets/banner.svg` + URL-safe text overlay. | Static. | **Text:** `npm install · npm run build · npm link` (install from source) · *Self-hosted · localhost-first · Tailscale-ready · MIT* · **Your agent is at the desk. You are on the couch.** |

**Timing check:** the sim run is 17 lines at 450 ms ≈ 7.7 s, so a prompt sent at 0:16.5 finishes around 0:24.5, the queued follow-up starts immediately and is stopped about 2.5 s later. If your take drifts, stretch the Diff shot by one second rather than rushing Stop.

---

## Honest-demo notes (read before recording)

- **There is no Approve/Deny dialog.** The "approve a follow-up" beat in this script is: you see the pending `Queued #1 …` row, decide to keep it, and the queue promotes it when the current run ends. Voiceover must not imply a permission prompt. If you want to show rejection, say: *"If it's wrong, Stop clears the queue."* (Send a second follow-up right before Stop to make the toast read **`Stopped · cleared 1 queued`**.)
- **Sim does not edit files or run `npm test`.** It streams a scripted session and writes a mock diff to `.pocketagent/sessions/<id>.diff`. The Diff tab pill says **mock diff**, which keeps the demo honest.
- **Do not show the QR or token in a close-up you post publicly.** The QR contains a live token for your PC. For social clips, film the QR from an angle and blur it, or restart the server after recording (a new token is generated) and re-pair.
- **HTTPS/Install button is not in this cut.** If you record over Tailscale Serve (`--public-url https://…`), you can add a 1.5 s beat showing the Chrome **Install** prompt; drop the terminal `sessions` shot to keep 45 s.
- **No Claude/Codex footage needed.** If you add a real-agent b-roll later, obey your provider's UI terms, blur repo names, and use a throwaway repo with no secrets.

---

## Editing notes

- **Cuts:** hard cuts on the beat. Speed up only the prompt-typing pauses (1.25–1.5×), never the streaming, Stop or tab switch — those are the proof.
- **Zoom:** punch in ~110% on (a) the QR code at 0:07, (b) the `Queued #1` row at 0:22, (c) the `■ Stopped by user.` line at 0:28, (d) the `mock diff · 2 files` pill at 0:31.
- **Highlight:** subtle rounded outline or soft glow around the Send button, the pending row, the Stop button and the Diff tab when they are used.
- **Captions:** burn in bold sans-serif captions near the lower third on phone shots; keep the top status pill visible. Provide an SRT with the same lines for muted autoplay.
- **Audio:** if you add music, keep it low under the sim "typing" ambience; a single satisfying click on Send / Stop is enough. A spoken VO is optional; the captions carry the story.
- **Brand assets:** hook and end card from `assets/banner.svg` (flat matte charcoal with the mint accent, matching the real app UI); vertical cover from `assets/social-preview.svg` cropped to 1080×1920, or `assets/phone-frame.svg` (charcoal/mint phone view) over a charcoal background with the tagline "Your agent is at the desk. You are on the couch."
- **Export:** H.264 MP4, 1080p (or 1080×1920), 30 fps, AAC audio, captions burned in + `.srt` sidecar.

---

## 15-second cutdown (for Shorts / Reels / TikTok)

| Time | Shot | Caption |
| --- | --- | --- |
| 0:00–0:02 | Banner hook | *Your agent is at the desk. You are on the couch.* |
| 0:02–0:05 | Terminal: serve command + QR appears | *One command. One QR.* |
| 0:05–0:08 | Phone: scan → scan animation or pre-paired Sessions → prompt 1 sent, stream running | *Scan. Prompt. Watch it work.* |
| 0:08–0:10 | `Queued #1` appears while streaming | *Queue the follow-up.* |
| 0:10–0:12 | Tap Stop → `■ Stopped by user.` | *Stop a runaway from the sofa.* |
| 0:12–0:14 | Diff tab with `mock diff · 2 files` | *Check the diff.* |
| 0:14–0:15 | Banner end card | *Install from source: `npm install && npm run build && npm link` — self-hosted PWA. Tailscale-ready.* |

---

## Copy for the post

**Post text (X / Mastodon / LinkedIn):**

> Your agent is at the desk. You are on the couch.
>
> pocketagent is a self-hosted Node server + installable PWA that lets you drive Claude Code, Codex, OpenCode, Gemini or the built-in sim from your phone: scan a QR, watch the live terminal, queue prompts, hit Stop, review the diff. No app store, no account, no relay. Localhost-first; Tailscale-ready for away-from-home.
>
> 45-second demo below. Install from source today: clone the repo, then `npm install && npm run build && npm link`.

**Hashtags (optional, pick 3–4):** `#codingagents` `#claudecode` `#codex` `#selfhosted` `#tailscale` `#pwa` `#devtools`

**Alt text for the video thumbnail:** Matte charcoal banner with a mint prompt mark and the wordmark "pocketagent", the tagline "Your coding agents in your pocket.", and a terminal preview, beside a phone showing a terminal streaming an agent session.
