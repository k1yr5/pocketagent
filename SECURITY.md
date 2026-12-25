# Security Policy

pocketagent gives a paired browser control over coding agents that can edit files and run commands on your machine. Treat the pairing token like an SSH key.

## Full policy and threat model

The complete security model — assets, trust boundaries, token handling, rate limiting, browser hardening, data on disk and known limitations — lives in [`docs/SECURITY.md`](docs/SECURITY.md). Read it before exposing the server beyond `127.0.0.1`.

The short version:

- `pocketagent serve` binds to `127.0.0.1` by default. `--host` / `--bind <addr>` widen that deliberately; `--public-url` only changes the URL printed in the QR code.
- A single bearer token (192 random bits, regenerated per run unless `--token` or `POCKETAGENT_TOKEN` is set) is the whole lock. Anyone who holds it can create sessions, run any agent command, send prompts, press Stop and read diffs.
- Every `/api/*` route requires the token except `GET /api/health`; the static PWA shell is public but contains no session data.
- Plain HTTP on a LAN or a direct Tailscale IP is not encrypted at the application layer. For HTTPS and an installable PWA, keep the default loopback bind and put Tailscale Serve in front of it (`--public-url https://…`). Do not port-forward pocketagent or put it on the public internet, and avoid Tailscale Funnel unless you accept the risk and rotate the token.
- Session logs, metadata and the live token in `.pocketagent/` are stored unencrypted on disk. `.pocketagent/` is git-ignored but may contain secrets your agent printed.

## Supported versions

Security fixes are made on the latest `0.1.x` release and on `main`. Pre-release snapshots older than the latest release are not supported.

## Reporting a vulnerability

**Do not open a public issue, discussion or pull request containing exploit details, real tokens, QR codes or private transcripts.**

1. Report privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub private vulnerability reporting / security advisory). This starts a thread that only the maintainers can see.
2. If private reporting is not available to you, contact a maintainer through the contact details on the repository owner's GitHub profile and ask for a private channel before sharing details.
3. Include what you found and its impact (what an attacker gains, and what they need first), the affected version or commit (`pocketagent --version`), your platform (OS, Node.js version, shell, LAN or Tailscale setup), minimal reproduction steps or a proof of concept with secrets redacted, and any fix or mitigation you have in mind.
4. What to expect: we aim to acknowledge reports within 3 working days, give an initial assessment (valid, needs more information, or out of scope) within 7 working days, and keep you updated while a fix is prepared. Please allow up to 90 days for a fix and release before public disclosure; we will coordinate timing and credit with you.
5. Do not test against systems you do not own or have permission to use, and avoid privacy violations, data destruction or service disruption while researching.

## Scope

**In scope** — vulnerabilities in pocketagent's own code, for example:

- bypassing token authentication on `/api/*` (beyond the intentionally public `/api/health`), leaking the token through responses, logs or the PWA, or flaws in the constant-time token comparison;
- cross-site scripting through terminal output, prompts, session names, diffs or the PWA shell, or bypassing the HTML shell's Content Security Policy;
- command or argument injection that escapes the intended agent-spec / `{prompt}` / `git` invocation model (beyond "a token holder can run custom agents", which is by design);
- path handling that lets an unauthenticated party or another local user read or modify data they should not reach;
- request-size, JSON parsing or rate-limit flaws with a concrete, reproducible impact;
- service-worker bugs that cache `/api/*` responses or leak live session data into the offline cache.

**Out of scope** — behaviour that follows from the documented design, and third-party issues:

- a token holder can run arbitrary agent commands, pick working directories, read transcripts and see diffs (that is the product);
- no sandboxing and no approval dialog for agent CLIs, or the behaviour and permissions of Claude Code, Codex, OpenCode, Gemini, Aider and other tools themselves;
- plain-HTTP traffic being readable or modifiable on a LAN or direct Tailscale IP, or a token leaking through a shared QR code, screenshot, shell history or a compromised phone or browser profile;
- issues that require an attacker to already control the machine, your OS account or your tailnet;
- missing hardening headers or best-practice findings without a demonstrated impact;
- output from automated scanners that does not describe a concrete, reproducible issue.

Report vulnerabilities in agent CLIs to their maintainers and Tailscale issues to Tailscale. If you are unsure whether something is in scope, report it privately and we will route it.

## Safe harbour

We will not pursue or support legal action against researchers who make a good-faith effort to follow this policy, avoid privacy violations and destructive testing, and give us a reasonable opportunity to fix and release before disclosure. If a third party brings action against you for such research, we will make it clear that your conduct was consistent with this policy.
