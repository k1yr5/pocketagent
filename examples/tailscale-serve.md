# Reaching pocketagent from your phone with Tailscale

pocketagent binds to `127.0.0.1` by default. There are two supported ways to
reach it from a phone. Both keep the token requirement; neither opens an
unauthenticated port.

## Option A — `--host` (simplest; LAN or Tailscale IP)

```sh
pocketagent serve --host --agent claude
```

- Binds `0.0.0.0`. When a Tailscale interface (`100.64.0.0/10`) is present, the
  QR code uses that address first; otherwise it uses your LAN IPv4 address.
- Make sure your phone is on the same Wi-Fi or on the same tailnet.
- Allow inbound TCP 8787 in your OS firewall if prompted (Windows Defender
  Firewall asks the first time; on Linux use `ufw allow 8787/tcp` only for the
  interfaces you trust).
- Traffic is plain HTTP. On untrusted Wi-Fi, prefer Option B.

## Option B — Tailscale Serve + `--public-url` (recommended; HTTPS + installable PWA)

Keep pocketagent on localhost and let Tailscale terminate HTTPS for your tailnet:

```sh
# 1. Proxy https://<machine>.<tailnet>.ts.net -> http://127.0.0.1:8787
tailscale serve --bg 8787

# 2. Tell pocketagent which URL to put in the QR code.
#    Use the MagicDNS name shown in `tailscale status` (it ends in .ts.net):
pocketagent serve --public-url "https://mybox.tailnet.ts.net" --agent claude
```

Why this is the best option:

- **HTTPS** — service workers and "Add to Home Screen" (installable PWA, offline
  shell) need a secure context. Plain LAN HTTP works as a mobile web app, but
  browsers will not install it or run the service worker.
- **No inbound firewall hole** — the server stays bound to `127.0.0.1`.
- **Only your tailnet can connect** — Tailscale Serve is not exposed to the
  public internet (unlike `tailscale funnel`).
- The printed QR code and `pocketagent pair` use the public HTTPS URL with the
  access token.

Useful commands:

```sh
tailscale serve status     # see what is proxied
tailscale serve reset      # remove the proxy
```

### Do not use Tailscale Funnel unless you mean it

`tailscale funnel` exposes the proxy to the public internet. pocketagent still
requires the 180-bit token and rate-limits per IP, but a public URL plus full
agent control is a serious risk. Keep Funnel off unless you understand the
trade-off and have rotated the token (`POCKETAGENT_TOKEN` or restart `serve`).

## Other HTTPS reverse proxies

Any TLS-terminating proxy (Caddy, nginx, Cloudflare Tunnel, a home VPN with
HTTPS) works the same way: forward to `http://127.0.0.1:8787`, then start
pocketagent with `--public-url https://your.host`.

Notes:

- Rate limiting uses the direct socket address. Behind a local reverse proxy
  every client appears as `127.0.0.1`, so the per-IP limit becomes a shared
  limit. That is acceptable for a single-user tool; tune it in code if you need
  finer control.
- The token is embedded in the QR URL. Anyone who can read the URL (browser
  history, screenshots, proxy logs) can control your agents until you restart
  the server with a new token.
