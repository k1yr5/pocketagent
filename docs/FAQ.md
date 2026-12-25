# frequently asked questions

Twelve questions people actually ask before (and right after) pointing pocketagent at their agent. For deeper dives, see [SHOWCASE.md](SHOWCASE.md), [SECURITY.md](SECURITY.md), [TAILSCALE.md](TAILSCALE.md) and [COMPARISON.md](COMPARISON.md).

---

### 1. Do I have to install an app on my phone?

No. pocketagent is a Progressive Web App served by your own machine. Scan the QR code with the Camera app, open the URL, and you are paired in a browser tab.

If you want an icon on your home screen:

- **Android Chrome over HTTPS** (for example via Tailscale Serve) or on the PC itself at `http://localhost:8787`: Chrome treats it as an installable app. Tap the **Install** button that appears in the top bar when the browser offers installation, or use the browser menu → **Install app** / **Add to Home screen**. You get a standalone window and the service worker shell.
- **iPhone/iPad over HTTPS:** Safari → **Share** → **Add to Home Screen**. On iOS the Home Screen app has separate storage from Safari, so if it asks you to pair, paste the token or URL from `pocketagent pair` once.
- **Plain `http://` LAN or Tailscale-IP URLs:** the browser does not treat these as secure origins, so the service worker and install prompt stay off. Everything still works in a tab, and "Add to Home screen" gives you a shortcut icon.

---

### 2. Which coding agents work — and do I need an API key?

pocketagent drives agent CLIs you already have installed and logged in. It does not resell tokens, proxy model calls, or need its own API key.

| Pick this agent | What pocketagent runs | Notes |
| --- | --- | --- |
| **Sim** | nothing — built-in demo | No key, no CLI, no files touched. Best first run. |
| **Claude Code** | `claude -p --permission-mode acceptEdits` | Prompt goes to stdin; file edits are auto-approved, other tools follow your Claude settings. Install with `npm install -g @anthropic-ai/claude-code`. |
| **Codex** | `codex exec --sandbox workspace-write --skip-git-repo-check -` | Prompt goes to stdin; writes are confined to the workspace sandbox. Install with `npm install -g @openai/codex`. |
| **OpenCode** | `opencode run --auto "<prompt>"` | Prompt passed as an argument per run; `--auto` auto-approves everything not explicitly denied. Install with `npm install -g opencode-ai`. |
| **Gemini CLI** | `gemini --output-format text --approval-mode auto_edit --skip-trust -p "<prompt>"` | Prompt passed as an argument per run; `auto_edit` allows file edits while shell commands stay blocked. Install with `npm install -g @google/gemini-cli`. |
| **Custom command…** | Whatever command line you type | Sent prompt lines go to stdin for long-lived agents, or replace `{prompt}` in the arguments per run. |

Run `pocketagent doctor` to see which CLIs are on your `PATH`, whether the current folder is a git repo, which network addresses (LAN / Tailscale) were detected and whether port 8787 is free. The agent's own login or environment variables (for example `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`) provide model access; pocketagent just passes its environment through.

---

### 3. Why can't my phone open the URL printed at startup?

Because the default is deliberately safe: pocketagent binds to `127.0.0.1` (loopback) unless you tell it otherwise. A phone cannot reach your PC's loopback address. The terminal banner says **"Local URL (this PC only)"** and prints a hint when that happens.

Your options:

```powershell
# LAN or Tailscale — listens on every interface (0.0.0.0); QR prefers Tailscale, then LAN
pocketagent serve --agent sim --host

# Tailscale only — listens on just that address (recommended for tailnet access)
pocketagent serve --agent sim --bind 100.x.y.z

# Keep localhost binding and put Tailscale Serve (HTTPS) in front
tailscale serve --bg 8787
pocketagent serve --agent sim --public-url https://your-pc.your-tailnet.ts.net
```

`--host` is a boolean switch (it takes no address). Use `--bind <address>` when you want one specific interface. Run `pocketagent doctor` to list your LAN and Tailscale addresses, and see [TAILSCALE.md](TAILSCALE.md) for the full walkthrough.

---

### 4. Is it safe to send the token and my terminal over plain HTTP on my LAN?

Only on a network you trust. pocketagent has no built-in TLS: with `--host` or a LAN `--bind`, the pairing token, your prompts, the terminal output and the diffs all travel as plain HTTP. On WPA2/WPA3 home Wi-Fi the radio link is encrypted, so a random outsider outside your house can't casually read it — but anyone with the Wi-Fi password, a compromised device on the LAN, or an attacker doing ARP spoofing can read **and modify** that traffic, including the app shell your phone runs.

Use Tailscale when you want encryption without thinking about it:

- `--bind 100.x.y.z` — traffic is wrapped in WireGuard between your phone and PC, and the port is invisible to the LAN. The browser still sees `http://`, so it is a tab/shortcut rather than a fully installable PWA.
- `tailscale serve --bg 8787` + `--public-url https://…` — HTTPS on your tailnet, a secure origin for the installable PWA, and pocketagent stays on `127.0.0.1`.

Rule of thumb: home Wi-Fi you control and a short session — LAN mode is acceptable. Café, hotel, office or guest Wi-Fi — Tailscale only, or don't start the server. Full details in [SECURITY.md](SECURITY.md).

---

### 5. Can I use pocketagent away from home or over cellular?

Yes, through Tailscale — and only through something like Tailscale. pocketagent is direct: there is no relay server and no cloud account, so it cannot traverse the internet on its own. Putting it on your tailnet lets your phone reach it from anywhere, including mobile data, even when your ISP uses CGNAT (where router port forwarding simply doesn't work).

Do **not** port-forward port 8787 or enable Tailscale Funnel; both would expose a single-token, plain-HTTP service to the public internet, where scanners find it quickly. Step-by-step Windows 11 + Android/iOS instructions are in [TAILSCALE.md](TAILSCALE.md).

---

### 6. What exactly happens when I tap Stop?

Stop is a real kill switch, not a pause button:

1. The server bumps the session's internal epoch, so any output still in flight from the old process is ignored.
2. It clears every queued prompt for that session.
3. It appends the system line **`■ Stopped by user.`** to the transcript and sets the status to **stopped**.
4. It kills the active agent's **entire process tree**:
   - **Windows:** `taskkill /PID <pid> /T /F`, with a fallback `child.kill()`.
   - **macOS / Linux:** the child runs as its own process group; the server sends `SIGTERM` to the group, waits up to 1.5 seconds, then sends `SIGKILL` if needed.
5. The phone shows a toast — **`Stopped`**, or **`Stopped · cleared N queued`** if prompts were waiting — and hides the pending queue rows.

If the session is a sim session, the scripted run simply stops emitting lines. If it is a long-lived custom agent, its process is gone; sending a new prompt starts a fresh process. For Claude Code, Codex, OpenCode and Gemini, each prompt is its own run anyway, so nothing is left behind. Stopping the server with `Ctrl+C` likewise kills all running agent process trees before exiting.

Stop does not delete the session or its transcript.

---

### 7. What happens if my phone loses signal or I close the tab mid-task?

Nothing bad happens to the agent. The agent process runs on your PC, not on the phone. Your prompts stay queued and the transcript keeps being written to `.pocketagent/sessions/<id>.jsonl`. Completion does not depend on the phone being connected.

When the phone reconnects (the PWA retries the stream automatically; you can also switch back to the tab or reopen the session):

- It asks the server for lines newer than the last sequence number it saw (`since=<lastSeq>`), replays whatever it missed, and then resumes the live SSE stream.
- If the server itself restarted while a prompt was running, the session reloads with status **exited** and a system line: **`⚠ Server restarted while a prompt was running — output may be incomplete.`** You can send a new prompt to continue.
- The Sessions list polls every four seconds while it is visible and no session is open, so finished sessions show their new status even after a long sleep.

---

### 8. Where are sessions, logs and the token stored? How do I delete them?

Everything is local, under `.pocketagent/` in the directory where you ran `pocketagent serve` (change it with `--state-dir <dir>`):

| File | What it holds |
| --- | --- |
| `server.json` | While the server runs: pid, host, port, **token**, URLs. Written owner-only on POSIX; removed on clean shutdown. `pocketagent pair` reads it. |
| `sessions/<id>.json` | Session metadata: name, working directory, agent, status, timestamps, prompt count. |
| `sessions/<id>.jsonl` | The **full transcript**, one JSON object per line: every prompt, output line and system message. Plain text — no redaction. |
| `sessions/<id>.diff` | Mock diff artifact for sim sessions. Real git diffs are computed on request and not stored. |

`pocketagent sessions` lists sessions from the command line (`--json` for scripts).

**To delete a session:** there is no delete button in the PWA yet. Call `DELETE /api/sessions/<id>` with your token (kills any running process and removes the `.json`, `.jsonl` and `.diff` files), or stop the server and remove those files from `.pocketagent/sessions/`. Sessions do not expire on their own; `.jsonl` files grow until deleted.

**Privacy tips:** transcripts can contain secrets the agent printed — treat them like shell history. Add `.pocketagent/` to your project's `.gitignore`, keep it out of OneDrive/Dropbox/iCloud sync, and on shared machines run with `umask 077` or a private `--state-dir` (only `server.json` is created `0600`; session files use your default umask/ACLs).

---

### 9. Does the token change every time I restart? Can I pin it?

Yes to both.

- **Default:** every `pocketagent serve` generates a fresh random token (24 random bytes, base64url, 192 bits) and prints it in the banner and QR code. After a restart, previously paired phones get `401` and show *"That token was rejected."* Run `pocketagent pair` on the PC and scan or paste the new URL.
- **Pinned token:** pass `--token <value>` or set the `POCKETAGENT_TOKEN` environment variable. The server then uses that value across restarts, which is handy for an always-on home-lab machine so your installed PWA keeps working without re-pairing.

If you pin a token, make it long and random (32+ characters from a password manager or `crypto.randomBytes`), never reuse one from another service, and don't put it in shared shell history. To rotate, restart with a new value — there is no per-device logout.

---

### 10. What is sim mode, and does it touch my project files?

`sim` is pocketagent's built-in demo agent. It needs no API key, no agent CLI and no network. When you send a prompt, it streams a scripted, ANSI-colored coding session over the same SSE pipeline as a real agent: it "reads" the prompt, "explores" two files (`src/greeting.ts` and `test/greeting.test.ts`), shows a small edit to `greet()`, reports a passing test run and prints a completion line. By default lines arrive every 70 ms (about 1.2 seconds total); `--sim-delay 400` slows it to roughly seven seconds so you can watch, queue and press Stop comfortably.

It does **not** touch your source files and does **not** run `npm test`. Its only write is the mock diff artifact at `.pocketagent/sessions/<id>.diff`, which the Diff tab displays (sim sessions always show that mock diff, even inside a real git repository). Use it to learn the UI, test a phone or network setup, record a demo or check that SSE is flowing — then switch the session's agent to Claude Code, Codex, OpenCode, Gemini or a custom command for real work.

---

### 11. The agent never asks me to approve commands. Why?

Because pocketagent has no permission-prompt UI. Its built-in profiles are configured for autonomous, non-interactive runs:

- Claude Code: `claude -p --permission-mode acceptEdits` — file edits are auto-approved; other tools follow your Claude settings / `--allowedTools`.
- Codex: `codex exec --sandbox workspace-write --skip-git-repo-check -` — writes are confined to the workspace sandbox.
- OpenCode: `opencode run --auto "<prompt>"` — `--auto` auto-approves everything not explicitly denied.
- Gemini CLI: `gemini --output-format text --approval-mode auto_edit --skip-trust -p "<prompt>"` — file edits are auto-approved, shell commands stay blocked.

The prompt queue is a work queue, not an approval gate: prompts you send while the agent is working wait their turn and run automatically when the current job finishes. The agent's own sandbox and approval settings (if any) apply, but nothing in pocketagent stops a tool call to ask "allow this?". Also note that for the argument-based profiles (OpenCode, Gemini, custom `{prompt}` commands), the prompt is passed on the command line and is briefly visible in the operating system's process list; the stdin-based profiles keep prompts out of argv.

If you want step-by-step command approval on your phone, use an agent that prompts interactively inside a terminal-oriented tool (dsh-Go, t3code, Happy-style clients, or SSH + tmux), or wire up a custom interactive command. With pocketagent, the safety net is: work in version control, keep tasks small, watch the live output, keep a hand near **Stop**, and review the **Diff** tab afterwards.

---

### 12. What does the Diff tab show — and why does it say "mock diff"?

The pill at the top of the Diff tab tells you the source:

- **`mock diff · 2 files`** — either the session is a **sim** session (which always uses its mock diff artifact), or a real agent ran in a folder that is **not a git repository**. The diff is a realistic sample (`src/greeting.ts` plus a new test file), not your actual code.
- **`git diff · N files`** — a real agent ran inside a git repository. pocketagent runs `git diff HEAD --no-color --no-ext-diff` in the session's working directory, so staged and unstaged changes to tracked files and newly staged files appear. Untracked files that were never added to the index do not. Output over 512 KB is cut and the pill adds **`· truncated`**.
- **"Working tree clean — no changes yet."** — it is a git repo and there is nothing to show (maybe the agent hasn't edited anything yet, or it committed its work).
- **"No diff yet. Send a prompt and check again."** — not a git repo and no diff available.

Hit **Refresh** after the agent finishes to re-pull. The tab is read-only: pocketagent does not stage, commit, push or open pull requests.

---

**Still stuck?** Run `pocketagent doctor` in your project folder. It checks Node, QR rendering, state-directory writability, git, each agent CLI, port 8787 and your network addresses, prints recommendations, and supports `--json` if you want to paste a clean report into a bug report.
