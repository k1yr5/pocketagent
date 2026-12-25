# Testing the PWA

This guide covers four things:

1. [Testing on a laptop with browser device emulation](#1-laptop-testing-with-device-emulation)
2. [Testing the install prompt and installability](#2-testing-the-install-prompt)
3. [Testing from a real phone over Tailscale](#3-testing-from-a-real-phone-over-tailscale)
4. [Diagnosing SSE and streaming problems](#4-sse-and-streaming-problems)

The whole first-run loop works with the built-in simulator and needs no API key, no agent CLI and no network beyond your machine.

## 0. Start the server

Build once, then serve the simulator:

```bash
npm install
npm run build
node dist/src/cli.js serve --agent sim
# or: npm start   (runs the same command)
```

If pocketagent is installed globally, use `pocketagent serve --agent sim` instead. On startup the server prints the agent, working directory, state directory, a QR code, the pairing URL, the token, and the security notice.

Facts that matter for the tests below:

- The default bind address is `127.0.0.1` on port **8787**. Phones cannot reach `127.0.0.1`; the banner tells you to re-run with `--host` (bind `0.0.0.0`), `--bind <addr>`, or `--public-url https://…`.
- Every URL carries `?token=<token>`. The token is a new random value each run unless you pass `--token <value>` or set `POCKETAGENT_TOKEN`. Fixing the token is what lets an installed PWA survive server restarts without re-pairing.
- On first load the PWA stores the token in `localStorage` (key `pocketagent.token`) and removes `?token=…` from the address bar. REST calls send `Authorization: Bearer <token>`; the SSE stream passes `?token=` because `EventSource` cannot set headers.
- There are two ways to pair another device: scan the QR, or run `pocketagent pair` on the PC. `pair` reads `.pocketagent/server.json` (it finds the state directory from the current folder, or pass `--state-dir <dir>`) and prints a fresh QR, URL and token for the running server. If the token was changed by a restart, `pair` shows the current one.
- The service worker caches only the app shell (`/`, manifest, icons) and never touches `/api/*`. Live data always comes from the network.

## 1. Laptop testing with device emulation

Use Chrome or Edge. `http://localhost:8787` counts as a **secure context**, so the service worker registers and the browser's install prompt is available even without HTTPS. `http://127.0.0.1:8787` also qualifies; the machine's LAN IP does not.

### 1.1 Desktop smoke test first

Open the printed `http://localhost:8787/?token=…` URL and run through the core loop before touching emulation:

1. The **Sessions** screen appears with an empty state. Tap **Start an agent** / **+ New session**.
2. In the sheet, keep **Sim · built-in demo** (the sheet preselects the server's default agent when it is one of the listed options), the prefilled working directory, and optionally type a name. Tap **Start agent**. The session opens with a `#s=<id>` hash in the URL.
3. Send `Add a greet option` with **Send**. The sim agent streams a scripted session line by line (about 70 ms per line by default), with ANSI colours, the **Agent is working** indicator and the status pill moving from `working` back to `ready`.
4. While it is still working, send two more prompts. They appear in the pending bar above the composer as `Queued #1 · …` and `Queued #2 · …`, and the pill shows `N queued`. When the first turn finishes, the queued prompts drain in order without you doing anything, and each pending row disappears as its prompt starts.
5. Queue a prompt and press **Stop**. The sim stops, the terminal gains a `■ Stopped by user.` system line, pending rows disappear, a toast reports `Stopped · cleared N queued` when prompts were waiting, and the pill shows `stopped`.
6. Open the **Diff** tab. The sim session shows the mock unified diff, with `mock diff · 2 files` in the source pill. **Refresh** reloads it. In a real git repository with a real agent this tab shows `git diff HEAD` (`git diff · N files`), and a clean working tree reports "Working tree clean — no changes yet."; outside git it falls back to the mock diff. Note that the pending bar is hidden while the Diff tab is active, and sending a prompt from there switches back to Terminal.
7. Reload the page while on the session. The `#s=<id>` deep link reopens the same session, loads the stored lines, then attaches the live stream.

To test pairing by hand, open a private window (no stored token): the **Pair this device** screen appears. Paste either the token alone or the full pairing URL and press **Connect**. A wrong value produces "That token was rejected. Run `pocketagent pair` on the PC and scan or paste a fresh one."

To test pairing rejection from the server side, change the token by restarting the server without `--token`, then reload an already-paired tab: it should drop back to the Pair screen with the same message.

### 1.2 Device emulation

1. Open DevTools (`F12`) and toggle the device toolbar (`Ctrl+Shift+M` on Windows/Linux, `Cmd+Shift+M` on macOS).
2. Pick a phone preset such as **iPhone 14 Pro** or **Pixel 7**, or set **Responsive** to about `390 × 844` with DPR 3 and touch emulation on.
3. Reload. Emulation keeps the origin `http://localhost:8787`, so the app is still a secure context and the service worker stays active. What changes is the viewport, pointer type, user agent and touch handling.

Check these in emulation:

- **Layout:** single column, no page-level horizontal scrolling. Terminal blocks wrap; the diff is the only thing that scrolls sideways (inside its own `<pre>`). The composer stays pinned to the bottom above the home indicator (`100dvh`), including when you rotate to landscape.
- **Touch and keyboard:** in touch mode `pointer: coarse` matches, so Enter in the prompt box inserts a newline and you send with the **Send** button. With a fine pointer (desktop mode) Enter sends and Shift+Enter inserts a newline.
- **Streaming layout shifts:** scroll up while the sim is streaming. Auto-scroll pauses and the **↓ Jump to latest** button appears; tap it or scroll back to the bottom to resume following.
- **Long transcripts:** after several sim runs, the terminal stays readable and scrollable. The server keeps a 2,000-line ring buffer per session (`--max-buffer` changes it), and the client trims its own `state.lines` array at about 2,200 entries, which is what reconnect dedupe and `since` use. The rendered DOM keeps everything shown since the session view was opened, so if a marathon session feels sluggish on an older phone, reload the `#s=<id>` deep link to re-render only the last 2,000 lines.
- **Slow network:** in the Network tab set throttling to *Slow 4G*. Streaming should still arrive incrementally. The list screen's 4-second refresh (only while visible and not inside a session) and the pending rows should feel responsive but not instant.
- **Dynamic viewport:** with *Responsive* mode, drag the vertical resize handle or emulate a URL bar; the composer should remain visible because the shell uses `100dvh`.

### 1.3 Inspecting the manifest and service worker

In DevTools open the **Application** panel:

- **Manifest:** name `PocketAgent`, id `/`, start URL `/`, scope `/`, display `standalone`, theme `#070b11`, icons `192×192`, `512×512`, and a `512×512` maskable entry. The panel's installability section is the most reliable check; Lighthouse's PWA audits change between Chrome versions, so treat the Application panel as ground truth.
- **Service Workers:** `sw.js` is activated and running. Tick **Update on reload** while iterating on the server; the worker calls `skipWaiting()` and `clients.claim()`, and its cache name is `pocketagent-shell-v1`.
- **Cache Storage:** `pocketagent-shell-v1` contains `/`, `/manifest.webmanifest`, `/icon-192.png`, `/icon-512.png` (plus runtime-cached icons).
- **Network:** requests for shell files show `(ServiceWorker)` in the Size column when they come from cache. `stream?token=…&since=…` is type `eventsource`, status 200, `Content-Type: text/event-stream`; the EventStream tab lists `state` and `line` frames. `/api/*` requests never show `(ServiceWorker)`.

Offline-shell test: stop the server (`Ctrl+C`), then reload while the Network tab is set to *Offline*. The cached shell loads and the connection pill shows offline; the session list is empty because API data is never cached. Start the server again with the **same token** (`--token` or `POCKETAGENT_TOKEN`); the app recovers on its next poll/reconnect. With a new random token it returns to the Pair screen instead.

### 1.4 What emulation cannot tell you

Device emulation changes layout and input, not the browser engine or the operating system. It cannot reproduce iOS Safari's dynamic toolbar, standalone-mode status bar, storage differences for home-screen apps, or the way iOS and Android freeze background tabs and kill idle sockets. Always confirm the checklist in [section 3.3](#33-real-phone-checklist) on an actual phone.

## 2. Testing the install prompt

### 2.1 How the app handles installation

- The page listens for `beforeinstallprompt`. When Chromium fires it, the event is saved and an **Install** button appears in the top bar — but only when you are not on the Pair screen.
- Tapping **Install** calls the saved event's `prompt()`; after the user accepts or dismisses, the button hides until the browser fires the event again.
- On `appinstalled` the button disappears and a toast reads `Installed to home screen`.
- iOS Safari never fires `beforeinstallprompt`, so the **Install** button never appears there; installation is done through **Share → Add to Home Screen**. That is expected, not a bug.
- Over plain HTTP on a LAN or Tailscale IP (anything other than `localhost`/`127.0.0.1` or HTTPS) the browser treats the page as an **insecure context**: no service worker, no `beforeinstallprompt`, no install button. The app still works as an ordinary web page in a tab. This is a browser rule, not a pocketagent setting.

### 2.2 Trigger conditions for Chromium

`beforeinstallprompt` only fires when all of the following hold:

1. The page is served from a secure context (`https://…` or `http://localhost:<port>`).
2. The web app manifest has a name/short name, icons of at least 192 px and 512 px, a `start_url`, and a `display` mode of `standalone`, `fullscreen` or `minimal-ui`. pocketagent's manifest (`/manifest.webmanifest`) satisfies this out of the box.
3. A service worker is registered, activated and has a `fetch` handler. `/sw.js` satisfies this.
4. The browser's engagement heuristic is satisfied: usually at least one reload or a short interaction, and not a recently dismissed install, not already installed, not an incognito/guest profile. On desktop Chrome the install icon also appears in the omnibox when the page is installable.

### 2.3 Test it on the laptop

1. Start the server on the default loopback bind (`serve --agent sim`) and open `http://localhost:8787/?token=…` in a normal Chrome or Edge window (not incognito).
2. Complete the pairing view so you are on the Sessions screen. Reload once if the button is not there yet.
3. If **Install** does not appear, open the Console before reloading and run:

   ```js
   window.addEventListener('beforeinstallprompt', (e) => console.log('install prompt available', e.platforms));
   ```

   Then check Application → Manifest for installability warnings and confirm `sw.js` is activated. A `beforeinstallprompt` listener that only logs proves the browser is ready even if the UI button is late.
4. Tap **Install** in the top bar. Accept the browser's install dialog. The app should reopen in its own standalone window without an address bar, the toast `Installed to home screen` should appear, and the **Install** button should be gone.
5. In the installed window, check that the token persisted: it should open straight to Sessions, not Pair. If it shows Pair, paste the token or URL from `pocketagent pair` — that is a one-time step inside the installed app.
6. Uninstall from the app window's menu (or `chrome://apps`) and confirm the tab version brings the Install button back on a later visit.

### 2.4 Test it on a phone

- **Android (Chrome/Edge):** requires HTTPS for installability, so use the Tailscale Serve URL from section 3.2. Either tap pocketagent's **Install** button or use the browser menu → **Install app** / **Add to Home screen**. A full install creates a WebAPK / standalone app icon.
- **iOS (Safari):** open the HTTPS URL, tap **Share → Add to Home Screen → Add**. There is no install button in the app on iOS. The service worker and offline shell only work on the HTTPS origin.
- After installing, launch from the home-screen icon. If the Pair screen appears, paste the token or open the pairing URL inside the installed app once. On iOS a Home Screen web app keeps its own storage separate from Safari, so pairing once inside the installed app is expected; with a fixed `--token`/`POCKETAGENT_TOKEN` you will not have to repeat it after server restarts.
- If you install over `http://192.168.x.x:8787` or `http://100.x.y.z:8787`, Chrome only offers a shortcut and iOS only bookmarks the page; there is no standalone PWA, no offline shell and no service worker. Use HTTPS when you want the real installed experience.

## 3. Testing from a real phone over Tailscale

There are two setups. **A** is a quick HTTP check over the tailnet and takes a minute. **B** gives you HTTPS, which is what you need for an installed, offline-capable PWA. Both keep traffic inside your tailnet; never use `tailscale funnel` for pocketagent, because that publishes the server to the public internet behind a single bearer token.

Prerequisites on the PC and the phone: Tailscale installed, signed in to the same tailnet, and connected (`tailscale status` on the PC shows the phone; the phone app shows the PC). MagicDNS should be on for setup B.

### 3.1 Option A — plain Tailscale IP (HTTP, no install)

1. Find the PC's Tailscale address: `tailscale ip -4` → `100.x.y.z`.
2. Start pocketagent bound to the tailnet. The tight choice is `--bind` with the Tailscale address, which listens only on the tailnet interface (not on LAN or localhost). `--host` is a boolean flag that binds `0.0.0.0`, exposing the port to every LAN as well; the QR code still prefers the Tailscale address over LAN addresses when one exists.

   ```bash
   # Tight: listens only on the Tailscale interface
   node dist/src/cli.js serve --bind 100.x.y.z --agent sim

   # Broader: listens on LAN + Tailscale (QR prefers the 100.x address)
   node dist/src/cli.js serve --host --agent sim
   ```

   Use `--bind` when you want tailnet-only; use `--host` only when you deliberately want LAN access too.

3. On Windows, allow Node.js through Windows Defender Firewall for private networks if prompted. If the phone times out while local use works, the firewall or a network profile marking the Tailscale adapter as Public is the usual cause.
4. On the phone (Tailscale connected), scan the QR with the camera. It opens `http://100.x.y.z:8787/?token=…` in the mobile browser, and the session flow from section 1.1 should work over the tailnet.
5. Expect the browser's address bar to keep showing the site as "Not secure" / plain HTTP. That is fine inside a trusted tailnet (WireGuard encrypts the transport), but the service worker and install prompt stay off because the page is not a secure context. On iPhone you can still use Share → Add to Home Screen, which makes a bookmark-style icon without the offline shell.

Troubleshooting: if the phone cannot load the page, confirm Tailscale is connected on both ends, ping the PC from the phone's Tailscale app (or `tailscale ping <phone>` from the PC), check that the server banner shows the 100.x URL, and temporarily allow Node on the firewall.

### 3.2 Option B — Tailscale Serve in front of localhost (HTTPS, installable PWA)

Tailscale Serve terminates HTTPS with a real certificate for your machine's `*.ts.net` name and proxies to a service on localhost. pocketagent keeps its default loopback bind, so no inbound port is opened and nothing is exposed to the LAN.

1. In another terminal on the PC, proxy port 8787 to your tailnet (HTTPS is the default for `serve`):

   ```bash
   tailscale serve --bg 8787
   tailscale serve status
   ```

   `--bg` keeps the proxy running in the background and across reboots. The first use may ask you to enable HTTPS certificates for the tailnet in the admin console. `tailscale serve status` prints the URL, for example `https://mybox.tailnet.ts.net`.
2. Start pocketagent with `--public-url` set to that HTTPS URL, so the QR code and `pocketagent pair` use it instead of a LAN address. Keep the default `127.0.0.1` bind:

   ```bash
   node dist/src/cli.js serve --agent sim --public-url https://mybox.tailnet.ts.net
   ```

   Pass the full `https://` URL. If you omit the scheme pocketagent assumes `http://`, and the QR code will point at plain HTTP. The server does not verify that Tailscale Serve is actually running; it only trusts the URL you gave it. Test from the phone once to confirm. If you changed `--port`, proxy the same port (`tailscale serve --bg 9000` for `--port 9000`).
3. The banner and QR now show `https://mybox.tailnet.ts.net/?token=…`. On the phone, with Tailscale connected, open that URL. You should get a valid certificate with no warning.
4. Because this is a secure context, everything is available: service worker, offline shell, **Install** button on Android/Chromium, and Add to Home Screen with real PWA behaviour on iOS. Install as described in section 2.4.
5. Verify streaming through the proxy: send a sim prompt and confirm lines appear one by one while the agent is "working", not all at once at the end. Tailscale Serve streams SSE without buffering; if lines only appear at the end, jump to section 4.
6. Optional but recommended for an installed app: restart pocketagent with a fixed token so the home-screen app does not lose access on every run:

   ```bash
   POCKETAGENT_TOKEN=<long-random-string> node dist/src/cli.js serve --agent sim --public-url https://mybox.tailnet.ts.net
   ```

   PowerShell: `$env:POCKETAGENT_TOKEN = "<long-random-string>"; node dist/src/cli.js serve --agent sim --public-url https://mybox.tailnet.ts.net`. Use at least 32 random characters and treat it like a password — it grants full control of your agents.
7. To stop sharing, run `tailscale serve --https=443 off` (add `--bg` if you started it in the background), or run `tailscale serve reset` to clear all Serve configuration. `tailscale serve status` shows what is currently exposed.

Notes for this setup:

- All proxied requests reach Node from `127.0.0.1`, so the per-IP rate limit (180 API requests per minute) is shared by every device using the proxy. One person with a phone and a laptop tab is far below that.
- Origin matters. `https://mybox.tailnet.ts.net`, `http://100.x.y.z:8787` and `http://192.168.x.y:8787` are three different origins with separate storage. Pair and install on the origin you intend to keep using; a PWA installed from the HTTPS origin will not see the token you saved on the LAN origin.
- `pocketagent pair` prints the public URL from the server state file, so you can pair a second device later without restarting.

### 3.3 Real-phone checklist

Run this on at least one iPhone and one Android device if you can:

- [ ] QR (or pasted URL) opens the app; `?token=…` disappears from the address bar after load; the status pill turns `live`.
- [ ] After clearing site data, the **Pair this device** screen appears; pasting the token or URL works; garbage input shows the rejection message.
- [ ] **New session → Sim → Start agent** creates a session and streams coloured output line by line.
- [ ] Sending two prompts while the first is running shows `Queued #1 · …` rows in the pending bar; the queue drains in order; the pill shows `N queued` in the meantime.
- [ ] **Stop** halts the sim, clears the pending rows (the toast reports `Stopped · cleared N queued` when prompts were waiting), prints `■ Stopped by user.`, and leaves the pill on `stopped`.
- [ ] **Diff** tab shows the mock diff for sim (and `git diff HEAD` for a real agent in a git repo); **Refresh** works.
- [ ] Lock the phone or switch apps for 30–60 seconds while output is streaming, then return: the connection pill goes `reconnecting` → `live` and the missed lines appear once, in order, with no duplicates.
- [ ] Reload while inside a session: the `#s=<id>` deep link restores the same session and its history.
- [ ] Stop the server, start it again with the same token while the session is open: the app shows `reconnecting`, then reattaches on its own within a few seconds. Start it with a new random token instead: the app falls back to the Pair screen.
- [ ] Rotate to landscape and back: the composer stays usable and the layout does not scroll sideways.
- [ ] Keyboard open: the prompt box and **Send** stay visible (dynamic viewport), and the page does not zoom on focus.
- [ ] Installed app (HTTPS origin only): launches standalone with the dark theme colour, keeps the token across app restarts, and reconnects after server restarts when a fixed token is configured.

### 3.4 Reset a device

- **Browser tab:** DevTools → Application → Storage → Clear site data, or in a private window. The token lives under `pocketagent.token` in local storage, the shell under cache `pocketagent-shell-v1`.
- **Installed app:** uninstall it and install again from the pairing URL (or paste the token on the Pair screen).
- **Server state:** stop the server and delete `.pocketagent/` (or the folder given with `--state-dir`) to remove saved sessions, logs and `server.json`, then start again. If you only stop and restart the server without deleting that folder, sessions survive and are listed again; one that was `working` when the server stopped comes back as `exited`, with a system line noting that the server restarted while a prompt was running (child processes do not outlive the server).

## 4. SSE and streaming problems

The live terminal is a single Server-Sent Events stream per open session:

```
GET /api/sessions/<id>/stream?token=<token>&since=<lastSeq>
Accept: text/event-stream
```

What the server does:

- Sends `retry: 2500` once, then `state`, `line` (with `id: <seq>`), `deleted` and `shutdown` events. `Last-Event-ID` and `?since=N` both work; missing lines from the session's ring buffer (default 2,000 lines) are replayed after the first `state` frame.
- Sends `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no` and a `: ping <timestamp>` comment every 15 seconds so idle proxies and phone NATs do not silently drop the connection.
- Tells clients about shutdown with a `shutdown` event before closing connections, so they reconnect instead of hanging.

What the client does:

- Opens `EventSource` with `since=<last line seq>` after loading the session via REST. Events with `seq <= lastSeq` are ignored, which is what prevents duplicates.
- When the browser reports an error, or the server sends `shutdown`, the client closes the `EventSource` itself and reconnects with its own backoff (starting at 800 ms, ×1.6 per attempt, capped at 6 s). Before each reconnect it reconciles through REST (`GET /api/sessions/<id>?since=<lastSeq>`), which catches missed lines, deleted sessions (404) and rejected tokens (401) before opening a new stream.
- While outside a session, the list refreshes every 4 seconds, but only while the tab is visible.

### 4.1 Lines arrive all at once when the turn ends (buffering)

If `curl` shows streaming but the phone shows one burst at the end, something between the phone and Node is buffering the response. Tailscale Serve does not buffer. Common culprits:

- **nginx** with default `proxy_buffering on`. pocketagent already sends `X-Accel-Buffering: no`, which nginx honours; if buffering persists (for example with caching or compression layers in front), set:

  ```nginx
  location / {
      proxy_pass http://127.0.0.1:8787;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_buffering off;
      proxy_cache off;
      gzip off;
      proxy_read_timeout 1h;
  }
  ```

- **Cloudflare, generic CDNs and free tunnel services** can buffer or compress responses, and some enforce short idle or total-duration limits on proxied requests. Their behaviour changes and is outside pocketagent's control. Use Tailscale Serve or a direct LAN/Tailscale connection instead.
- **Antivirus or corporate TLS-inspecting proxies** on the phone or laptop that buffer `text/event-stream`. Test on cellular data with Tailscale to rule them out.
- **Compression middleware** placed in front of Node: gzip buffers chunks unless explicitly flushed. pocketagent itself does not compress responses.

Confirm where the problem is with `curl` from the PC (use `-N` to disable curl's own buffering):

```bash
TOKEN=<token>
SID=<session id>
curl -N "http://127.0.0.1:8787/api/sessions/$SID/stream?token=$TOKEN&since=0"
```

You should see `retry: 2500`, `event: state` frames and then `event: line` frames as the sim runs. If curl streams line by line on the PC but the phone still waits, the problem is in the path between them; if curl also waits, check whether you are hitting the right port/proxy and whether the session is actually producing output (open the session in the desktop browser first).

### 4.2 Connection drops, background tabs and frozen phones

This is the most common "it stopped updating" report, and it is usually the phone, not pocketagent:

- **Background tabs are suspended.** iOS Safari freezes or discards background tabs within seconds to minutes; Android Chrome freezes tabs after a few minutes and may kill the page under memory pressure. A frozen tab cannot read the SSE socket, so the connection dies or stalls silently. The server's 15-second heartbeat keeps active connections alive, but nothing can keep a frozen tab reading.
- **What recovery looks like.** When you return to the app, the browser delivers the socket error (sometimes after a short delay), the client reconciles by REST and reopens the stream with `since=<lastSeq>`. Lines produced while you were away are replayed from the server's ring buffer; pending prompts and session status catch up through the `state` frames. Give it a few seconds. If the pill still says `live` but no new lines arrive for more than about 30 seconds while the agent is working, reload the page; the `#s=<id>` deep link restores the session from the persisted log.
- **Tailscale on the phone can sleep.** With the Tailscale app disconnected or suspended by the OS (Low Power Mode, aggressive battery savers), packets stop flowing and the stream stalls until Tailscale reconnects. When that happens the client's next reconnect attempt fails and it keeps retrying with backoff, then recovers when the VPN is back.
- **Wi-Fi ↔ cellular handoff** breaks the TCP connection without a clean close. The client usually notices through `onerror` on the next heartbeat or write; if the UI looks stuck, toggle airplane mode or reload.
- **The tab was frozen for a long time and the server restarted in between.** Sessions are persisted to `.pocketagent/sessions/<id>.json` and `<id>.jsonl` and reloaded on startup (up to the ring-buffer limit). A prompt that was running when the server stopped is marked `exited`, and the log gains a system line saying the server restarted while a prompt was running.
- **Design for it:** do not rely on live token-by-token output in the background. Send a prompt, lock the phone, and when you come back the session view will resync to the latest output.

### 4.3 Reconnect loops and authentication (401 / 404 / 429)

| Symptom | Cause | Fix |
| --- | --- | --- |
| Session view flips to **Pair this device** with "That token was rejected…" | The server was restarted without `--token` / `POCKETAGENT_TOKEN`, so it issued a new random token. The client's REST reconcile got a 401 and cleared the stored token. | Pair again with `pocketagent pair`, or restart with a fixed token next time. |
| Session view jumps back to Sessions with "Session no longer exists" | The session was deleted (or the server now uses a different `--state-dir`, so the old session file is gone). Reconcile got a 404. | Nothing to fix; create a new session. |
| Requests fail with HTTP 429 and `Retry-After` | More than 180 API requests in a minute from one IP. Rare in normal use; usually several tabs/devices reloading in a loop, or a script polling hard. Behind a reverse proxy every client shares the 127.0.0.1 bucket. | Wait for `Retry-After` seconds, close extra tabs, stop scripts. Check `X-RateLimit-Remaining` on API responses. |
| Pill alternates `reconnecting` / `live` every few seconds | The stream is being cut by something with a very short idle timeout, or the server is being restarted repeatedly. | Test with `curl -N`; check proxy timeouts (heartbeats are every 15 s, so timeouts should be well above that). |
| Server restarts are slow to recover | Client backoff grows from 800 ms up to a 6 s cap while the server is down. | Expected; it reattaches within a few seconds after the server is back on the same port and token. |

If you see duplicate lines, missing lines, or a `deleted`/`shutdown` event that the UI handles incorrectly, that is a real bug worth reporting. Capture the browser Network tab's EventStream frames (redact `token=…`) and the server console output, then open a bug report with the details requested by the issue template.

### 4.4 Quick API smoke tests

With the server running and `TOKEN`/`SID` set in your shell:

```bash
# Public health check (no token)
curl http://127.0.0.1:8787/api/health

# Authenticated info and session list
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8787/api/info
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8787/api/sessions

# Send a prompt to a sim session (202 with queue position)
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"prompt":"hello from curl"}' http://127.0.0.1:8787/api/sessions/$SID/prompt

# Session detail, optionally only lines after a sequence number
curl -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8787/api/sessions/$SID?since=0"

# Stop (kills the child process and clears the queue)
curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8787/api/sessions/$SID/stop

# Live stream
curl -N "http://127.0.0.1:8787/api/sessions/$SID/stream?token=$TOKEN&since=0"
```

`GET /api/sessions/:id/stream` is held open for the whole time a session view is on screen, and `GET /api/sessions/:id/diff` is fetched whenever you open or refresh the Diff tab. If those work in `curl` and the list works in the browser, any remaining problem is in the client-side connection handling described above.
