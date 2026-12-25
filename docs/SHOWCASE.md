# showcase: one evening, one couch, one agent

This is a walkthrough of a real pocketagent session as it actually behaves in version 0.1.0: the commands you type, the labels you see on the phone, and what happens under the hood at each step. Nothing here needs an API key — the story runs in **sim mode**, the built-in demo agent, with one small custom command to show what Stop does to a real process.

**Cast:** Maya, a developer on Windows 11. Her Android phone (a Pixel 9). A desktop PC with Node.js 20+, `pocketagent` installed from source (`npm install`, `npm run build`, `npm link`), and Tailscale running on both devices. Her project folder is `C:\Users\maya\projects\acme-api`.

**Why sim mode first:** `sim` streams a scripted, ANSI-colored coding session — reading a prompt, exploring two files, editing `greet()`, running tests, reporting a result — and writes a mock unified diff. It never touches her real source files and needs no agent CLI or key. It is the fastest way to see the whole loop: pair, prompt, queue, stop, diff.

---

## 21:07 — leaving the desk

Maya has a small task in mind: add an "excited" option to a greeting helper and cover it with tests. She starts pocketagent in the project directory, bound only to her PC's Tailscale address, and slows the sim's line delay to 400 ms so the scripted run lasts about seven seconds instead of the default 70 ms (about 1.2 seconds).

```powershell
cd C:\Users\maya\projects\acme-api
pocketagent serve --agent sim --sim-delay 400 --bind 100.101.102.103
```

The terminal prints a banner (abridged):

```
  pocketagent 0.1.0 — Your coding agents in your pocket.

  Agent     sim (built-in demo — no API key needed)
  Workdir   C:\Users\maya\projects\acme-api
  State     C:\Users\maya\projects\acme-api\.pocketagent
  Bound     100.101.102.103:8787

  Scan to pair your phone:
    ██▀▀▀▀▀██  ▀▄ █▀ ▄▀▄ ...
    [ QR code for http://100.101.102.103:8787/?token=… ]

  URL       http://100.101.102.103:8787/?token=<random-token>
  Token     <random-token>

  Security: the token grants full control of your agents — keep the QR private.
  Press Ctrl+C to stop. Pair another device with `pocketagent pair`.
```

Three things are worth noticing in that banner:

- **`--bind 100.101.102.103`** means the server listens only on the Tailscale interface. Her LAN can't reach it, the public internet can't reach it, and even `localhost` on the PC can't reach it. Only devices on her tailnet can.
- **The token is random per run.** It was generated with 24 bytes of randomness and lives only in this server process and `.pocketagent/server.json` (written with owner-only permissions on POSIX). If she restarts the server, a new token is generated and old pairings stop working.
- **The QR code encodes the URL with the token.** Whoever holds that QR can control her agents, so she keeps it off screen shares and doesn't screenshot it.

She leaves the desk. The PC stays on.

---

## 21:08 — the couch, the QR code, the tab

Maya sits on the couch, wakes her phone (Tailscale is already on), and points the Camera app at the QR code on her monitor. Android shows the URL preview; she taps it. Chrome opens:

```
http://100.101.102.103:8787/?token=<random-token>
```

Here is what the PWA does on load:

1. It reads `token` from the query string, stores it in this browser's local storage under `pocketagent.token`, and calls `history.replaceState` to strip `?token=…` from the address bar. The secret does not sit in her tab title, her visible URL, or a shared link she might copy later.
2. It calls `GET /api/info` with `Authorization: Bearer <token>` to confirm the token still works.
3. The connection pill in the top-right turns **live**, and the Sessions screen appears. Because this is a fresh browser, it shows the empty state: **"No sessions yet"** with a **Start an agent** button.

The top bar has the **>_ pocketagent** brand button on the left, the connection pill in the middle, and — when she later opens the HTTPS Tailscale Serve address — an **Install** button that appears only when Chrome offers installation.

> **Why `http://100.x.y.z` and not `https://`?** On the direct Tailscale IP there is no TLS, so Chrome treats the page as a plain HTTP origin: everything works, but the full installable-PWA flow (service worker, install prompt) stays off. WireGuard still encrypts the traffic between phone and PC. If she wants a real HTTPS origin and the Install button, she uses `tailscale serve --bg 8787` and starts pocketagent with `--public-url https://<pc>.<tailnet>.ts.net` — see [TAILSCALE.md](TAILSCALE.md).

---

## 21:09 — kicking off a task in sim mode

Maya taps **+ New session**. A bottom sheet slides up:

- **Agent:** already set to **Sim · built-in demo (no key needed)** because the server was started with `--agent sim`. The other options are Claude Code, Codex, OpenCode, Gemini CLI, and **Custom command…**.
- **Working directory:** pre-filled with `C:\Users\maya\projects\acme-api`.
- **Name:** optional; she types `greet: excited option`.

She taps **Start agent**. The phone sends `POST /api/sessions`. The server creates a session with a short random id, writes `<id>.json` and an empty `<id>.jsonl` under `.pocketagent/sessions/`, and returns the session in `ready` state. The phone navigates to the session view: name and meta at the top, a status pill, a **Stop** button (disabled for now), **Terminal / Diff** tabs, the stream area, and the composer with a **Send** button.

She types her prompt and taps **Send**:

> Add an excited option to greet() and cover it with tests.

The prompt appears as her chat bubble, the status pill flips to **working**, and the "Agent is working" indicator starts pulsing. The phone has opened an EventSource to `/api/sessions/<id>/stream?token=…&since=…`, and the sim script arrives line by line with real ANSI colors converted to styled spans:

```
● sim agent · demo workspace · offline · no API key
⏺ Reading prompt: "Add an excited option to greet() and cover it with tests."
⏺ Exploring repository (2 files)
  └ src/greeting.ts
  └ test/greeting.test.ts
⏺ Update(src/greeting.ts)
  - export function greet(name: string): string {
  -   return `Hello, ${name}!`;
  + export interface GreetOptions { excited?: boolean }
  + export function greet(name: string, options: GreetOptions = {}): string {
  +   const mark = options.excited ? "!" : ".";
  +   return `Hello, ${name.trim() || "world"}${mark}`;
⏺ Update(test/greeting.test.ts)
  + expect(greet("Ada", { excited: true })).toBe("Hello, Ada!");
⏺ Bash(npm test)
  ✓ 14 passed, 0 failed (0.9s)
✔ Done — 2 files changed, +12 −3 · demo diff ready in the Diff tab
```

Every line is also appended to `.pocketagent/sessions/<id>.jsonl` as a JSON line, so the transcript survives a phone disconnect, a browser refresh, or a server restart. If the phone scrolls up to re-read the top of the output, the auto-scroll stops and a **↓ Jump to latest** button appears instead of yanking her back down.

**What sim does not do:** it does not edit `src/greeting.ts` or run `npm test`. The text above is a scripted demo; the only file it writes is the mock diff artifact for this session. With a real agent profile, the same UI wraps the actual CLI process.

---

## 21:09:40 — queueing (and "approving") a follow-up

The first run is still streaming. Maya already knows what she wants next. She types into the composer while the status pill reads **working**:

> Now add a changelog entry for the new option.

She taps **Send**. The server accepts it with `202` and returns `position: 1, queued: 1`. Nothing interrupts the active run. Instead:

- The composer clears and a pending row appears directly above it: **`Queued #1 · Now add a changelog entry for the new option.`**
- The status pill updates to **working · 1 queued**.
- Her queued prompt is held in memory in FIFO order. When the first job finishes, the server automatically promotes it, writes it to the transcript as her next prompt bubble, and starts the next job.

**The honest version of "approving" the follow-up:** pocketagent does not have agent permission prompts. Its built-in Claude Code, Codex, OpenCode and Gemini profiles run headless with non-interactive approval settings (`--permission-mode acceptEdits`, a workspace-write sandbox, `--auto`, and `auto_edit` with shell commands blocked), and there is no Approve/Deny dialog for tool use. The moment of approval here is a human one: she reads the pending row — `Queued #1 · Now add a changelog entry…` — decides it is still the right next step, and lets it run. If she changed her mind, **Stop** is the reject button: it clears every queued prompt along with the active job.

The second sim run starts on its own and runs the same scripted pattern for the changelog prompt. When it finishes, the queue is empty and the status pill returns to **ready**.

---

## 21:10 — stopping a runaway agent

The sim is polite and finishes in seconds. Real agents sometimes aren't: they start a refactor that touches forty files, or run a test watcher that never exits. Maya wants to know the Stop button handles a genuinely runaway process, so she tests it with a zero-dependency stand-in.

She taps the back arrow to return to Sessions, then **+ New session**:

- **Agent:** **Custom command…**
- **Command:** `node -e "setInterval(()=>console.log('still refactoring...'), 500)"`
- **Name:** `runaway stand-in`

She taps **Start agent**. Custom commands without a `{prompt}` placeholder run as a long-lived interactive process: the server spawns `node`, pipes its stdout and stderr, and keeps it alive across prompts. She sends any prompt to get it going; within half a second the terminal starts filling with a new line every 500 ms:

```
still refactoring...
still refactoring...
still refactoring...
```

The status pill stays **working** because output keeps arriving, and the **Stop** button is enabled. She lets it run for a few lines, then taps **Stop**.

What happens next is real process management, not a UI trick:

1. The phone sends `POST /api/sessions/<id>/stop`.
2. The server bumps the session's internal epoch so any late output from the old process is ignored, clears the prompt queue, and appends a system line: **`■ Stopped by user.`**
3. It kills the **entire process tree**:
   - **Windows:** `taskkill /PID <pid> /T /F` (tree, forced), then a fallback `child.kill()`.
   - **macOS / Linux:** the child was spawned as its own process group, so the server sends `SIGTERM` to `-pid`, waits up to 1.5 seconds, and escalates to `SIGKILL` if anything is still alive.
4. The session status becomes **stopped**. If prompts were waiting, the toast says **`Stopped · cleared 2 queued`** and the pending rows vanish; otherwise it just says **`Stopped`**.

The `still refactoring...` lines stop immediately. There is no orphaned `node` process left behind — which is exactly the property that matters when the command being stopped is an agent that spawns test runners, bundlers or language servers of its own.

Tap **Stop** a second time? It is disabled once the session is `stopped` and nothing is running or queued. Sending a new prompt to a stopped session works: the server spawns a fresh process for it. To get rid of the stand-in entirely, she leaves it; sessions are cheap, and `DELETE /api/sessions/<id>` removes its files.

---

## 21:11 — checking the diff

Maya taps the brand button to go back to Sessions, opens `greet: excited option` again, and switches to the **Diff** tab. The header pill reads **`mock diff · 2 files`**. Below it is a syntax-colored unified diff with `+` lines in green and `-` lines in red:

```diff
diff --git a/src/greeting.ts b/src/greeting.ts
index 3f9a1c2..8b2d4e1 100644
--- a/src/greeting.ts
+++ b/src/greeting.ts
@@ -1,5 +1,14 @@
-export function greet(name: string): string {
-  return `Hello, ${name}!`;
+export interface GreetOptions {
+  excited?: boolean;
+}
+
+export function greet(name: string, options: GreetOptions = {}): string {
+  const trimmed = name.trim() || "world";
+  const mark = options.excited ? "!" : ".";
+  return `Hello, ${trimmed}${mark}`;
 }
diff --git a/test/greeting.test.ts b/test/greeting.test.ts
new file mode 100644
...
+test("greets by name", () => {
+  expect(greet("Ada")).toBe("Hello, Ada.");
+  expect(greet("Ada", { excited: true })).toBe("Hello, Ada!");
+  expect(greet("  ")).toBe("Hello, world.");
+});
```

A **Refresh** button sits next to the source pill so she can re-pull the diff after the queued follow-up finishes.

How the Diff tab picks its source:

- **Sim sessions** always return the mock diff artifact written to `.pocketagent/sessions/<id>.diff`, even if the working directory happens to be a git repository. That keeps the demo deterministic.
- **Real agents** get `git diff HEAD` from the session's working directory when it is a git repository (the pill says **`git diff · N files`** and adds **`· truncated`** if the output was cut at the 512 KB cap). Because it diffs against `HEAD`, staged and unstaged edits to tracked files appear, as do newly staged files; untracked files that were never added to the index do not. It is not a commit, push or PR tool.
- Outside a git repository, real agents fall back to the mock diff, and the Diff tab says so with its **mock diff** pill.

The diff confirms the story she'd expect from the terminal: a new `GreetOptions` interface, a trimmed name with a `"world"` fallback, an excited `!`, and three assertions covering the normal, excited and blank-name cases.

---

## 21:12 — seeing the result

She goes back to **Sessions**. The list shows both cards, newest first:

- **`runaway stand-in`** — pill **stopped** — meta `node · C:\Users\maya\projects\acme-api · just now`
- **`greet: excited option`** — pill **ready** — meta `sim · C:\Users\maya\projects\acme-api · 2m ago`

The phone goes dark. The story isn't over at the desk, though. The next morning Maya opens a terminal in the same folder and runs:

```powershell
pocketagent sessions
```

```
ID          STATUS    AGENT         NAME                          STARTED           LAST ACTIVITY
----------  --------  ------------  ----------------------------  ----------------  ----------------
7f3a91c2e4  stopped   node          runaway stand-in              2026-12-25 21:10  2026-12-25 21:10
a1b2c3d4e5  ready     sim           greet: excited option         2026-12-25 21:09  2026-12-25 21:09
```

Everything is still there because it lives on her machine, in `.pocketagent/`:

```
.pocketagent/
  server.json                  # while the server runs: pid, host, port, token, URLs
  sessions/
    7f3a91c2e4.json            # metadata for the runaway stand-in
    7f3a91c2e4.jsonl           # its full transcript, one JSON object per line
    a1b2c3d4e5.json
    a1b2c3d4e5.jsonl
    a1b2c3d4e5.diff            # the mock diff shown in the Diff tab
```

If she wants the same phone to keep working after a restart, the server will have generated a fresh token, so she runs `pocketagent pair` in that folder and scans the new QR code — or restarts with `--token` / `POCKETAGENT_TOKEN` to pin a token deliberately (see [SECURITY.md](SECURITY.md) for why rotating is the safer default).

**What was real and what was simulated in this story:**

| Beat | Real or simulated |
| --- | --- |
| QR pairing, token auth, token stripped from the URL bar | Real |
| Live SSE terminal stream, ANSI-to-HTML colors, reconnect and replay | Real |
| Prompt queue (`Queued #1 …`), FIFO dispatch, queue cleared by Stop | Real |
| Stop on the custom `node` stand-in (process-tree kill, `■ Stopped by user.`) | Real OS process, really killed |
| Sim transcript and "14 passed" result | Scripted by `sim` |
| Diff contents for the sim session | Mock diff artifact |
| Session metadata and transcript files under `.pocketagent/sessions/` | Real |

---

## Doing the same thing with a real agent

Once the loop makes sense in sim mode, swap the agent. The profile table in the server is:

| Profile | What gets spawned | How the prompt is delivered |
| --- | --- | --- |
| `sim` | nothing (built-in) | scripted locally, ~70 ms per line by default |
| `claude` | `claude -p --permission-mode acceptEdits` | written to stdin, then stdin is closed |
| `codex` | `codex exec --sandbox workspace-write --skip-git-repo-check -` | written to stdin, then stdin is closed |
| `opencode` | `opencode run --auto "{prompt}"` | substituted into the argument for each run |
| `gemini` | `gemini --output-format text --approval-mode auto_edit --skip-trust -p "{prompt}"` | substituted into the argument for each run |
| custom | the exact command line you supplied | stdin lines for long-lived processes, or `{prompt}` substitution per run |

Vendor CLIs change their flags often; if one has drifted, run `pocketagent doctor`, check `your-agent --help`, and override the profile with a custom command line.

```powershell
# Claude Code in the project; phone on the same Wi-Fi for tonight
pocketagent serve --agent claude --host --cwd C:\Users\maya\projects\acme-api

# Or stay tailnet-only with Tailscale Serve + HTTPS and installable PWA
tailscale serve --bg 8787
pocketagent serve --agent claude --public-url https://your-pc.your-tailnet.ts.net
```

In the **+ New session** sheet, pick the agent for that session (the sheet defaults to whatever `--agent` was at launch, and any session can use a different one) and set the working directory. From there the phone experience is identical: stream, queue, Stop, Diff. The difference is that the output is the real CLI's output, the edits are real edits, and Stop kills the real process tree.

---

## Three workflows

### 1. The commute

**Setup:** PC left running at home with `tailscale serve --bg 8787` in front of the default localhost bind, pocketagent started with `--public-url https://home-pc.<tailnet>.ts.net --agent claude`. The PWA is installed to the Android or iPhone home screen from that HTTPS URL (so the service worker shell is cached).

**Scene:** 08:12 on a train, one bar of LTE. Maya had kicked off a refactor before leaving. She opens the icon, Tailscale connects in the background, and the Sessions list fills in. The last thing the agent printed before the tunnel dropped is still in the terminal; when the EventSource reconnects, it passes `since=<last seq>` and the server replays the lines she missed. She queues a follow-up — "skip the snapshot files, just fix the callers" — checks the Diff tab to confirm only the two caller files changed, and lets the queued prompt run when the active one finishes.

**Why it works:** the phone never needed an open port, a VPN profile of its own, or a public URL. The HTTPS origin from Tailscale Serve means the installed PWA opens standalone. If she'd used `--bind 100.x.y.z` instead, she'd open the same URL in a mobile tab, still over WireGuard.

**Commute rules that keep it safe:** keep Tailscale on for the whole session; never bookmark a bare `http://` tailnet URL on a device that might later join an untrusted network without Tailscale; don't read the terminal over someone's shoulder if the screen shows env values or API keys; remember a cellular reconnect is normal — the transcript is on the server, not in the tab.

### 2. The couch

**Setup:** the same home network. Either `pocketagent serve --agent sim --sim-delay 400 --host` for LAN on trusted home Wi-Fi, or — better habit — the `--bind 100.x.y.z` / Tailscale Serve setup from this showcase.

**Scene:** evening, laptop closed, TV on. A small idea: add rate-limit headers to an endpoint. Maya starts a session from the phone, picks `sim` if she just wants to see the flow or `claude`/`codex` for real work, names it, and types the task. She watches the ANSI output scroll, leaves a follow-up in the queue while the first run is still going, and keeps half an eye on the status pill. When the agent drifts into a bigger refactor than she asked for, she taps **Stop**, sees `■ Stopped by user.`, rewords the prompt and sends it again. The Diff tab confirms the small change she actually wanted. She taps the Sim or custom session to show a friend how the queue behaves, then goes back to the show.

**Why it works:** the phone is the remote; the desktop does the work. Sessions stay open on the PC, so when she walks back to her desk she can run `pocketagent sessions` and read the same transcripts in the files under `.pocketagent/sessions/`.

### 3. The home lab over Tailscale

**Setup:** an always-on Windows mini PC or Linux box runs pocketagent as a service (for example a Scheduled Task or NSSM on Windows, systemd on Linux), bound to the tailnet only:

```powershell
pocketagent serve --agent codex --cwd D:\code --bind 100.64.0.12 --port 8787 --token <a-long-random-token>
```

or, with Serve giving it HTTPS, `pocketagent serve --agent codex --public-url https://homelab.<tailnet>.ts.net` behind `tailscale serve --bg 8787`. Her phone also carries the Tailscale app, and the tailnet has two devices besides her phone that can reach the box (her laptop and tablet). MagicDNS gives the box a stable name, so the QR code doesn't change when the ISP shuffles things around.

**Scene:** a long migration is running on the box. From a café she opens pocketagent, checks the stream, sends "run only the auth tests next", then closes the tab. Hours later, from her laptop, she opens the same URL to check the queue and diff. When the migration finishes and the process exits, the card shows `exited` (or `ready` after an idle one-shot run); if it failed, the transcript ends with `✖ Agent exited with code N.`

**Home-lab practices:**

- Bind to the Tailscale IP (`--bind 100.x.y.z`) or use `tailscale serve` + `--public-url`; never router-forward port 8787 and never use Tailscale Funnel.
- If the machine reboots, the token changes unless you pass `--token` or set `POCKETAGENT_TOKEN`. On an always-on box a pinned token is reasonable; make it long and random (32+ characters), keep it out of shell history if you can (set the environment variable in the service definition), and rotate it by restarting with a new value.
- Use Tailscale ACLs to limit which of your devices can reach the box on 8787, and disable key expiry for an always-on server only if you accept the trade-off.
- Sessions that were `working` when the server died reload as `exited` with the line `⚠ Server restarted while a prompt was running — output may be incomplete.` Only the last 2,000 lines per session are loaded into memory by default (`--max-buffer` changes that); the full `.jsonl` stays on disk.
- Treat `.pocketagent/sessions/*.jsonl` like shell history: transcripts can contain anything the agent printed, including secrets. See [SECURITY.md](SECURITY.md).
