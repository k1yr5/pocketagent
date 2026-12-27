# Contributing to pocketagent

Thanks for being here. pocketagent is deliberately small: one server process, one embedded PWA, one runtime dependency. Contributions that keep it easy to audit, install and run on a laptop are the most valuable.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Quick setup

```sh
git clone https://github.com/k1yr5/pocketagent.git && cd pocketagent
npm install
npm run build
npm test            # builds, then runs node:test on dist/test/*.test.js
node dist/src/cli.js serve --agent sim
```

Requirements: Node.js 20 or newer, npm, git. There are no native modules and no bundler. `npm link` puts the `pocketagent` binary on your PATH while developing.

## Ground rules

- **Strict TypeScript, ESM, Node 20+.** Keep `tsc` clean with the existing `tsconfig.json`. Relative imports use `.js` extensions (`./manager.js`), and type-only imports use `import type`.
- **Minimal dependencies.** Runtime dependency budget is currently `qrcode-terminal`. Prefer Node built-ins (`node:http`, `node:crypto`, `node:zlib`, `node:test`). No native modules, no frameworks, no CDN assets in the PWA.
- **No stubs or TODOs in shipped code.** If it is not implemented, it belongs in the README roadmap, not behind a placeholder.
- **Tests come with behavior.** Every bug fix needs a regression test; every feature needs coverage in `test/`. Run `npm test` before opening a PR.
- **Keep the security model intact.** Token required on all `/api/*` routes except `/api/health`, constant-time comparison, localhost binding by default, per-IP rate limit, sanitized ANSI→HTML, CSP, no-referrer. If a change touches auth, rate limiting, process spawning or HTML generation, explain the threat model in the PR.
- **Match the surrounding style.** Single quotes, semicolons, 2-space indent, descriptive names, comments only where the *why* is not obvious.
- **Small, focused PRs.** One concern per PR beats a 2,000-line kitchen sink.

## Project layout

```
src/
  cli.ts, cli-run.ts   CLI entry + serve / pair / sessions / doctor
  server.ts            HTTP server, auth, rate limit, SSE, static PWA routes
  manager.ts           SessionManager: queue, ring buffer, processes, persistence
  agents.ts            Agent profiles + command-line parser + Windows quoting
  ansi.ts              stripAnsi + ansiToHtml + HTML escaping
  sim.ts               Scripted demo agent + mock unified diff
  diff.ts              git diff / mock diff / truncation
  pwa.ts               Embedded HTML/CSS/JS, manifest, service worker
  icons.ts             Pure-TS PNG icon generator + SVG icon
  network.ts           URL candidates, LAN/Tailscale detection
  auth.ts, rate-limit.ts, state.ts, fsutil.ts, errors.ts, types.ts, version.ts
test/                  node:test suites + helpers (compiled to dist/test)
```

## Testing

`npm test` compiles everything and runs each suite explicitly, so it works on Windows without shell globbing:

```
node --test dist/test/ansi.test.js dist/test/agents.test.js dist/test/auth.test.js \
  dist/test/diff.test.js dist/test/fsutil.test.js dist/test/network.test.js \
  dist/test/icons.test.js dist/test/session.test.js dist/test/api.test.js \
  dist/test/cli.test.js dist/test/rate-limit.test.js dist/test/state.test.js \
  dist/test/qr.test.js
```

Tips:

- Use `makeTempDir()` from `test/helpers.ts` for state directories and `rmDir()` in `finally`.
- `startServer({ port: 0, ... })` picks an ephemeral port. Always `await handle.close()` in `finally` so SSE sockets and timers are cleaned up.
- If a test hosts a server in-process and also runs the CLI, use an **async** `spawn` (`runCliAsync` in `test/cli.test.ts`); `spawnSync` blocks the event loop and starves the in-process server.
- Prefer polling with `waitFor()` over fixed sleeps. Keep sim delays small (`simDelayMs: 0` or `1`) except when testing cancellation or ordering.
- New test files must be added to the `test` and `test:only` scripts in `package.json`.

CI runs `npm run build` and `npm test` on Ubuntu with Node 20, 22 and 24, plus Windows with Node 22.

## Adding or improving an agent profile

Default profiles live in `KNOWN_PROFILES` in [`src/agents.ts`](src/agents.ts). Each profile has `command`, `args`, `mode`, `label`, `blurb`, `install`.

- `stdin-oneshot` — fresh process per prompt; prompt + newline written to stdin, then stdin is closed. Completion = process exit.
- `arg-oneshot` — fresh process per prompt; every `{prompt}` token in `args` is replaced with the prompt text. Completion = process exit.
- `interactive` — custom commands without `{prompt}`; one long-lived process, prompt + newline written to stdin. Completion = quiet window (`--idle-ms`) or process exit.

Guidelines:

1. **Check the real CLI first.** Run `your-agent --help` with the version you have. Flags drift; note the tested version in your PR.
2. **Prefer one-shot/headless modes** for vendor CLIs — completion is exact and there is no TUI to parse.
3. **Be explicit about permissions.** Don't silently add `--dangerously-skip-permissions`-style flags; if a profile needs auto-approval to be non-interactive, document it in the `blurb` and README table.
4. **Never assume TTY.** Pipes only: stdin, stdout, stderr.
5. **Update docs and tests.** Add a unit test for profile resolution in `test/agents.test.ts`, update the README compatibility table with honest verification status, and consider adding a preset under `extras/agent-presets/` (see [`extras/README.md`](extras/README.md) for the schema).
6. **Custom workflows don't need code.** Document `--agent "cmd --args"` recipes in an issue or in `examples/` instead.

Fixtures in `test/session.test.ts` show how to test a real child process without any vendor CLI (interactive stdin bot, `{prompt}` one-shot bot, missing-command failure).

## Changing the PWA

The UI is one template literal in `src/pwa.ts`. Keep it dependency-free and CDN-free.

- Client JS avoids template literals and `${}` so the outer template literal stays simple; use string concatenation and `var`/`function` style consistent with the file.
- Escape only via `textContent` or `innerHTML` fed by server-generated sanitized `html`; never interpolate unescaped user/agent text into HTML.
- Every `$('id')` referenced in JS must exist in the markup. `test/api.test.ts` extracts the inline script, parses it with `vm.Script`, and checks ids.
- Remember CSP: no inline event handler attributes (`onclick=…`), no remote fonts/scripts.
- Bump the `CACHE` name in `SW_JS` if you change the precache list.

## Changing the API or SSE

- Keep `README.md`'s API table in sync.
- SSE lines must carry `id: <seq>`; replay honors `Last-Event-ID` before `?since=`.
- New error responses should be JSON `{ "error": "code", "message": "human readable" }` with an appropriate status code. Throw `PocketAgentError` from manager code and `HttpError` from the server layer.
- Persisted session log lines are `OutputLine` JSON objects (one per line). If you add fields, keep loading old logs tolerant.

## Commit, PR and review

- Write imperative commit subjects (`manager: clear queue on stop`), keep the body short and factual.
- Fill out the [pull request template](.github/PULL_REQUEST_TEMPLATE.md): what changed, how it was verified, and any risk to the security model.
- Use the issue templates for bug reports, feature requests and agent adapters. Include OS, Node version, `pocketagent doctor --json` output with the **token removed**, and exact reproduction steps.
- Please be patient and kind in review. This is a small volunteer project.

## Security issues

**Do not open a public issue for vulnerabilities.** Use GitHub's private vulnerability reporting / security advisory for this repository. Include impact, reproduction steps and affected versions. We aim to acknowledge within a few days. Never paste real access tokens, QR codes or private prompts into issues, discussions or screenshots.

## Good first contributions

- Add a profile or preset for a CLI agent you use (with version notes).
- Improve mobile accessibility or keyboard handling in the PWA.
- Add tests for POSIX process-group kill (Linux) if you spot a gap.
- Docs: a short recipe in `examples/` showing your agent + Tailscale Serve setup.
- Pick an item from the README roadmap — open an issue first so we can agree on scope.

Thanks for helping make pocketagent better.
