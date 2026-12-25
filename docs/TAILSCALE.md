# Tailscale setup: pocketagent away from home

pocketagent binds to `127.0.0.1` by default, which means only the computer running it can reach it. That is the right default for a tool that can run commands through your coding agents, but it also means your phone cannot open the URL until you deliberately make the server reachable.

There are two honest ways to do that:

1. **LAN mode** (`--host`): anyone on the same Wi-Fi as your computer can reach the port. Fine for a quick couch session on a network you own; plain HTTP, no encryption on the wire.
2. **Tailscale** (recommended): a private WireGuard network between your own devices. Your phone can reach your computer from anywhere — including cellular — and nobody else can, and you never open a port on your router.

This guide sets up option 2 on **Windows 11 + Android or iPhone**, and explains why it works even when your ISP puts you behind CGNAT.

---

## Why port forwarding is not the answer: CGNAT in one minute

Most home internet plans and virtually all mobile plans do not give you a real, reachable public IPv4 address anymore. Instead your provider runs **CGNAT (Carrier-Grade NAT)**: dozens or hundreds of subscribers share one public IP address, and the provider's router decides which inbound traffic belongs to whom.

What that means for you:

- Your home router's WAN address is often something like `100.64.17.42`, `10.20.3.8` or `192.168.1.2` — a private or shared address, not a public one.
- Inbound connections from the internet have nowhere to go. **Port forwarding on your router cannot work** because the public IP is not yours.
- Even without CGNAT, exposing a plain-HTTP pocketagent to the internet means the pairing token and your terminal stream cross the public internet unencrypted, and internet-wide scanners find open ports within minutes.

Quick check if you are curious: compare the WAN IP shown in your router's status page with the IP shown at a "what is my IP" site. If they differ — or if the WAN IP is in `100.64.0.0/10`, `10.0.0.0/8`, `172.16.0.0/12`, or `192.168.0.0/16` — you are behind CGNAT or double NAT. (A WAN address in `100.64.0.0/10` looks similar to Tailscale's address range on purpose: both use the shared address space from RFC 6598, but Tailscale's use of it is private to your tailnet.)

Tailscale sidesteps the whole problem: both your PC and your phone make **outbound** connections to Tailscale's coordination service, discover each other, and build an encrypted WireGuard tunnel directly between the two devices. When a direct path is possible, traffic goes straight over it; when it is not, Tailscale relays encrypted packets through its DERP relays. Either way:

- No ports are opened on your router or PC firewall to the public internet.
- Traffic is encrypted end-to-end with WireGuard; the coordination server helps devices find each other but does not carry your terminal in plaintext.
- Your devices get stable private addresses in `100.64.0.0/10` (for example `100.101.102.103`), which work from any network.
- It works behind CGNAT, on hotel Wi-Fi and on cellular.

> **Tailscale vs. a public tunnel:** Tools that publish your local port to a public URL (ngrok-style tunnels, Cloudflare Tunnels, Tailscale Funnel) put a login page or token-protected app on the open internet. pocketagent has a single bearer token and no user accounts, so do **not** use Funnel or any public tunnel to expose it. Keep it inside your tailnet.

The free Tailscale Personal plan is more than enough for one phone and one PC; check [tailscale.com/pricing](https://tailscale.com/pricing) for current plan limits.

---

## What you need

- A Windows 11 PC with [Node.js 20 or newer](https://nodejs.org) and `pocketagent` installed from source. pocketagent is not on npm yet: clone the repository, then run `npm install`, `npm run build`, and `npm link` so the `pocketagent` command is on your `PATH` (or call `node dist/src/cli.js` in its place). Run `pocketagent doctor` once to confirm everything is in place.
- An Android phone (Android 9+) or an iPhone (iOS 15+).
- A free Tailscale account (sign in with Google, Microsoft, GitHub, or email).
- Optional: a coding-agent CLI such as Claude Code, Codex, OpenCode or Gemini on the PC. For your first run, the built-in `sim` agent needs nothing.

Throughout this guide, replace `100.x.y.z` with your PC's actual Tailscale IP, and `your-pc.your-tailnet.ts.net` with your PC's MagicDNS name. Both are shown by the commands below.

---

## Part 1 — Install Tailscale on Windows 11

1. Install Tailscale using one of these:
   - **winget (PowerShell):**
     ```powershell
     winget install Tailscale.Tailscale
     ```
   - Or download the Windows installer from [tailscale.com/download/windows](https://tailscale.com/download/windows) and run it.
2. After installation, open **Tailscale** from the system tray (it may ask you to sign in) and sign in with your account. The tray icon turns active when the PC is connected.
3. Open **PowerShell** or **Terminal** and confirm the PC is on your tailnet:
   ```powershell
   tailscale status
   tailscale ip -4
   ```
   `tailscale ip -4` prints one address in `100.64.0.0/10`, for example `100.101.102.103`. That is your PC's tailnet IP. Write it down; you need it in Part 3.
4. Optional but useful: in the [Tailscale admin console](https://login.tailscale.com/admin/machines), open this machine's menu and choose **Disable key expiry** if you want the PC to stay reachable without periodically signing in again from that machine. Do not do this on laptops you take to untrusted places unless you understand the trade-off.

> Tailscale runs as a Windows service, so it stays connected in the background. You do not need to keep the Tailscale window open.

---

## Part 2 — Choose how pocketagent listens

You have two good patterns. Pick one; you can switch later.

### Option A — Bind directly to the Tailscale IP (simplest, no HTTPS)

Start pocketagent with `--bind` set to the PC's Tailscale address. It then listens **only** on the tailnet interface — not on your LAN, not on localhost, not on the public internet.

```powershell
cd C:\Users\you\projects\my-app
pocketagent serve --agent sim --bind 100.101.102.103
```

The startup banner prints a QR code and a URL like:

```
http://100.101.102.103:8787/?token=<random-token>
```

- Only devices signed in to your tailnet can reach `100.101.102.103:8787`.
- Traffic is encrypted on the wire by WireGuard between your phone and PC.
- The browser sees `http://` (not `https://`), so it is **not** a secure context: the full installable PWA (service worker, install prompt) is unavailable. You still get the complete app in a browser tab and can add a home-screen shortcut, which is fine for most people.
- If your PC has no Tailscale IP yet or Tailscale is disconnected, the bind fails; bring Tailscale up first.

> Use `--bind`, not `--host`, when you want tailnet-only. `--host` is a boolean flag that binds `0.0.0.0`, which also exposes the port to every device on your Wi-Fi and office LAN. Use `--host` only when you deliberately want LAN access; the QR code then prefers the Tailscale URL when Tailscale is up, but the port is still reachable from the LAN.

### Option B — Tailscale Serve in front of localhost (HTTPS, full PWA install)

Keep pocketagent on its safe default `127.0.0.1` binding and let Tailscale terminate HTTPS for your tailnet. This is the best experience on a phone: a real `https://` origin, a secure context, and a fully installable PWA.

1. **Allow the loopback-only server to be reached by Serve** (nothing to change): start pocketagent with a public URL that matches your Tailscale Serve address. First find your machine's MagicDNS name:
   ```powershell
   tailscale status --json | Select-String '"DNSName"'
   ```
   It prints something like `your-pc.your-tailnet.ts.net.` (note the trailing dot; drop it in URLs). You can also see the name in the Tailscale admin console under **DNS → MagicDNS**.
2. **Enable HTTPS certificates once.** In the [Tailscale admin console](https://login.tailscale.com/admin/dns), make sure **HTTPS Certificates** is enabled (it normally is by default).
3. **Expose port 8787 to your tailnet with Serve:**
   ```powershell
   tailscale serve --bg 8787
   tailscale serve status
   ```
   `tailscale serve status` prints something like:
   ```
   https://your-pc.your-tailnet.ts.net (tailnet only)
   |-- / proxy http://127.0.0.1:8787
   ```
   `--bg` keeps the rule active in the background. Remove it later with `tailscale serve reset`.
4. **Start pocketagent with `--public-url`** so the QR code and `pocketagent pair` use the HTTPS address:
   ```powershell
   cd C:\Users\you\projects\my-app
   pocketagent serve --agent sim --public-url https://your-pc.your-tailnet.ts.net
   ```
   The banner now shows `https://your-pc.your-tailnet.ts.net/?token=<random-token>`, pocketagent itself still listens only on `127.0.0.1:8787`, and every request from your phone travels: phone → WireGuard tunnel → Tailscale → HTTPS on your PC → `127.0.0.1:8787`.

Notes for Option B:

- `tailscale serve` serves **only** within your tailnet. Do not run `tailscale funnel`; Funnel would publish the app to the public internet.
- Because Serve connects to pocketagent from `127.0.0.1`, every tailnet client shares one rate-limit bucket (180 API requests per minute by default). That is plenty for one phone; if you share the tailnet with many devices, be aware.
- If `tailscale serve --bg 8787` errors about HTTPS not being enabled, turn on HTTPS Certificates in the admin console (step 2) and retry.
- For a Linux/systemd unit, firewall notes and more on Serve, see [`examples/tailscale-serve.md`](../examples/tailscale-serve.md) in this repository.

---

## Part 3 — Pair your phone

### Android

1. Install **Tailscale** from the Play Store.
2. Open it, tap **Sign in**, and use the same account you used on the PC. Approve any sign-in prompt.
3. Turn the Tailscale switch **on**. A small VPN key icon appears in the status bar. (If Android's battery saver disconnects Tailscale in the background, set Tailscale's battery usage to **Unrestricted** in Android Settings → Apps → Tailscale → Battery.)
4. Pair pocketagent:
   - **Easiest:** open the **Camera** app or Google Lens on the phone and point it at the QR code in the PC's terminal. Tap the URL preview; it opens in Chrome. With Option A the URL starts with `http://100.…`; with Option B it starts with `https://….ts.net`.
   - **Or type it manually:** open Chrome and enter the URL printed in the terminal, including `?token=…`. The full URL is also printed by `pocketagent pair` on the PC at any time.
5. On first load, the token is saved in this browser's local storage and removed from the address bar. You land on the **Sessions** screen.
6. Make it feel like an app:
   - **Option B (HTTPS):** Chrome may offer to install pocketagent, or tap the **Install** button in the app's top bar (it appears when the browser fires its install prompt). You can also use Chrome's menu → **Install app** / **Add to Home screen**. This gives you a standalone icon with the service worker and offline shell.
   - **Option A (HTTP):** Chrome cannot fully install it because the origin is not HTTPS. Use the menu → **Add to Home screen**; you get a shortcut icon that opens in Chrome. Everything works, it just looks like a browser tab.

### iPhone and iPad

1. Install **Tailscale** from the App Store.
2. Open it, sign in with the same account, and turn the connection **on**. A **VPN** badge appears in the status bar.
3. Pair pocketagent:
   - Open the **Camera** app and point it at the QR code in the PC's terminal, then tap the banner that appears. It opens in Safari.
   - Or type the URL from the terminal into Safari, including `?token=…`.
4. Add it to the Home Screen: tap **Share** (the square with an arrow) → **Add to Home Screen** → **Add**. With Option B (HTTPS) it runs standalone with the service worker; with Option A it is a home-screen shortcut that opens in Safari.
5. **iOS tip — pair once inside the Home Screen app too.** On iOS, a Home Screen web app has its own storage separate from Safari. If the newly added app shows the **Pair this device** screen, run `pocketagent pair` on the PC (or read the token from the terminal) and paste the token or full URL into that screen once. It is saved from then on.
6. If you use a personal hotspot or a strict VPN setup, keep Tailscale as the active VPN; pocketagent does not need any other VPN.

---

## Part 4 — Test that it works away from home

Do this before you rely on it:

1. On the phone, turn **Wi-Fi off** (use cellular data), keep **Tailscale on**.
2. Open the pocketagent home-screen icon (or the URL).
3. You should see **live** in the top-right connection pill and the Sessions list.
4. Optional sanity check in the phone browser: open `http(s)://<your address>/api/health` — this endpoint is public and returns JSON with `"ok": true, "name": "pocketagent"` if the network path works.
5. Now turn Tailscale **off** on the phone and reload. The page should fail to load (or keep showing the cached shell as offline). That is the expected security boundary: no tailnet, no access.

Also check from a different Wi-Fi (a café, a friend's house) when you get a chance.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Terminal says `Local URL (this PC only)` and the QR points to `localhost` | pocketagent is on the default `127.0.0.1` binding, which a phone cannot reach | Use `--bind 100.x.y.z` (Option A) or `tailscale serve` + `--public-url https://…` (Option B). `pocketagent doctor` lists your LAN and Tailscale addresses. |
| Phone loads forever on `http://100.x.y.z:8787` | Tailscale is off on the phone, or the PC is offline, or `--bind` used the wrong IP | Check `tailscale status` on the PC and the Tailscale toggle on the phone. Re-run `tailscale ip -4` and restart pocketagent with that address. |
| `tailscale ping 100.x.y.z` works on the PC, but the phone still can't connect | Windows Defender Firewall is blocking inbound connections to Node.js on the Tailscale interface | In Option A, allow Node.js through Windows Security → Firewall & network protection → Allow an app through firewall (Private), or switch to Option B, where pocketagent only listens on `127.0.0.1` and needs no firewall rule. |
| Page loads, but says **That token was rejected** | The server restarted and generated a new token, or you opened a stale bookmark without a token | On the PC run `pocketagent pair` and scan/paste the fresh URL. Tokens are random per run unless you start with `--token` or `POCKETAGENT_TOKEN`. |
| Works on home Wi-Fi, not on cellular | Tailscale is not active on cellular, or the battery saver killed it | Turn Tailscale on; set battery usage to Unrestricted (Android). Confirm the VPN key/VPN badge is visible. |
| `tailscale serve --bg 8787` fails | HTTPS certificates not enabled, or you are not logged in to Tailscale | Enable HTTPS Certificates in the admin console DNS page; run `tailscale up` and sign in if needed. |
| `tailscale serve status` shows the proxy, but the browser shows a certificate error | The `.ts.net` certificate is still being issued, or you opened the wrong hostname | Wait a minute and retry; copy the exact URL printed by `tailscale serve status`. |
| `Error: listen EACCES` or `EADDRINUSE` | Port 8787 is taken or blocked | Use `--port 8788` (and update the Serve target to `tailscale serve --bg 8788`). |
| The QR code is too small to scan from the PC screen | Terminal font size | Maximize the terminal or zoom in; or run `pocketagent pair` in a larger window. Optionally use `pocketagent pair --json` to copy the URL to your phone another way. |
| iOS Home Screen app asks to pair again | Separate storage between Safari and Home Screen apps on iOS | Paste the token/URL once into the Home Screen app's pair screen. |

---

## Security checklist for tailnet use

- Prefer **Option A (`--bind 100.x.y.z`)** or **Option B (`--public-url` + `tailscale serve`)** over `--host` or router port forwarding.
- Never enable **Tailscale Funnel** for pocketagent, and never forward port 8787 on your router.
- The pairing token is the whole lock. Anyone who has it can create sessions, send prompts, stop processes and read diffs. Keep the QR off screenshots, streams and chat.
- Run `pocketagent serve` only when you need it, or stop it with `Ctrl+C` when you are done. A stopped server has no attack surface.
- On a shared tailnet (family, team), use Tailscale ACLs or device sharing controls to limit who can reach the PC on port 8787.
- Read [SECURITY.md](SECURITY.md) for the full threat model.
