# extras

Optional material that lives beside the core server. Nothing in this folder is imported by `pocketagent` at runtime, so nothing here can break an install.

| Path | What it is |
| --- | --- |
| [`agent-presets/`](agent-presets/) | Portable JSON descriptions of how to drive six agents: `claude`, `codex`, `opencode`, `gemini`, `aider`, and the built-in `sim`. |
| [`pwa-testing.md`](pwa-testing.md) | Hands-on guide for testing the PWA: desktop device emulation, the install prompt, reaching it from a real phone over Tailscale, and fixing SSE / streaming problems. |

## agent-presets

Each `agent-presets/<name>.json` file describes one agent invocation: the executable, its flags, how the prompt is delivered, what environment it needs, and the caveats. They are useful in two ways:

1. **As a reference** when you choose flags for a real agent CLI or write a custom `--agent` command for pocketagent.
2. **As input for a generic preset runner** (a fork, a wrapper, or another tool) that loads presets from JSON.

> **These files are not loaded automatically.** pocketagent 0.1.0 resolves an agent spec to a built-in profile (`sim`, `claude`, `codex`, `opencode`, `gemini`) or parses it as a custom command line. The presets below tell you which custom command line reproduces each one with current CLI flags, and what to expect from it.

### Schema

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | Preset identifier, identical to the file name without `.json`. |
| `command` | string \| null | Executable on Linux and macOS (and on Windows when it is a real `.exe` on `PATH`). `null` for the built-in simulator, which spawns nothing. |
| `args` | string[] | Arguments placed before the prompt. |
| `windows_command` | string \| null | Executable to use on Windows: usually an npm `.cmd` shim or a native `.exe`. `null` only for `sim`. |
| `windows_args` | string[] | Windows argument list. Identical to `args` in every preset here; it exists separately so a shim that needs different quoting or flag spelling can be described without forking the file. |
| `stdin_mode` | `"line"` \| `"prompt_arg"` | How the prompt reaches the agent (see below). |
| `cwd_default` | string | Default working directory, resolved relative to the directory the server was started in. `.` means "the project folder pocketagent runs in". |
| `env_passthrough` | string[] | Optional environment variables a runner should forward from its own environment so the CLI can authenticate or reach the network. Baseline variables (`PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `TEMP`, locale) are assumed to be inherited already. |
| `notes` | string | Invocation details, what gets auto-approved, streaming options, and version caveats. |

#### How `stdin_mode` works

- **`prompt_arg`** — argv becomes `[command, ...args, prompt]` exactly once per prompt, and stdin is closed or ignored. Each preset arranges for the end of `args` to be a flag that takes the prompt as its value (`-p` for Gemini, `--message` for Aider) or a mode switch followed by the prompt as a positional argument (`-p` for Claude, `exec` for Codex, `run` for OpenCode).
- **`line`** — the prompt is written to stdin followed by a newline. A long-lived, line-oriented agent keeps running and receives the next prompt the same way. For a CLI that reads stdin until end-of-file and then exits (for example `claude -p` with no prompt argument, or `codex exec -`), close stdin right after writing the line and expect one process per prompt.

All five external presets use `prompt_arg`, because none of those CLIs is a plain line-oriented REPL over stdin; one-shot invocation is the most predictable surface across versions. The built-in `sim` agent takes prompts in-process, so its `stdin_mode` value is only there to satisfy the shared schema.

### The presets

| Preset | What it runs | Auto-approved by default | Output to expect | Windows command |
| --- | --- | --- | --- | --- |
| [`claude.json`](agent-presets/claude.json) | `claude -p --permission-mode acceptEdits --output-format text "<prompt>"` | File edits only; other tools follow your settings and `--allowedTools` | Final answer printed when the turn completes | `claude.exe` (npm installs: `claude.cmd`) |
| [`codex.json`](agent-presets/codex.json) | `codex exec --sandbox workspace-write --skip-git-repo-check "<prompt>"` | Writes inside the workspace sandbox; no approvals are requested | Progress on stderr, final message on stdout | `codex.cmd` |
| [`opencode.json`](agent-presets/opencode.json) | `opencode run --auto --format default "<prompt>"` | Everything not explicitly denied (`--auto`) | Streamed reply | `opencode.exe` (1.x npm installs: `opencode.cmd`) |
| [`gemini.json`](agent-presets/gemini.json) | `gemini --output-format text --approval-mode auto_edit --skip-trust -p "<prompt>"` | File edits; shell commands stay blocked | Final text (or one JSON object with `--output-format json`) | `gemini.cmd` |
| [`aider.json`](agent-presets/aider.json) | `aider --yes-always --no-auto-commits --no-gitignore --no-pretty --no-check-update --message "<prompt>"` | Every confirmation, including proposed shell commands; edits left uncommitted | Streamed reply with reduced formatting | `aider.exe` |
| [`sim.json`](agent-presets/sim.json) | Built-in simulator, no process spawned | Nothing to approve — it is a scripted demo | Scripted ANSI session streamed line by line | none (in-process) |

### Using a preset with pocketagent today

A pocketagent session takes an **agent spec**: one of the built-in names (`sim`, `claude`, `codex`, `opencode`, `gemini`, plus `echo` as an alias for `sim`), or a custom command line. A custom command line that contains `{prompt}` runs once per prompt with `{prompt}` replaced by the prompt text; a custom command line without `{prompt}` is treated as a long-lived interactive agent that receives prompts on stdin. The same spec works for `--agent` on the command line, and for **Custom command…** in the PWA's **New session** sheet.

| Preset | Built-in spec | Equivalent custom spec that uses this folder's flags |
| --- | --- | --- |
| claude | `claude` (runs `claude -p --permission-mode acceptEdits`, prompt on stdin) | `claude -p --permission-mode acceptEdits --output-format text {prompt}` |
| codex | `codex` (runs `codex exec --sandbox workspace-write --skip-git-repo-check -`, prompt on stdin) | `codex exec --sandbox workspace-write --skip-git-repo-check {prompt}` |
| opencode | `opencode` (runs `opencode run --auto {prompt}`) | `opencode run --auto --format default {prompt}` |
| gemini | `gemini` (runs `gemini --output-format text --approval-mode auto_edit --skip-trust -p {prompt}`) | `gemini --output-format text --approval-mode auto_edit --skip-trust -p {prompt}` |
| aider | not built in | `aider --yes-always --no-auto-commits --no-gitignore --no-pretty --no-check-update --message {prompt}` |
| sim | `sim` (or `echo`) — built in, nothing to spawn | — |

Example — start the server with the Aider preset as the default agent for every new session:

```bash
# macOS / Linux
node dist/src/cli.js serve --host --agent "aider --yes-always --no-auto-commits --no-gitignore --no-pretty --no-check-update --message {prompt}"
```

```powershell
# Windows (PowerShell)
node dist/src/cli.js serve --host --agent "aider --yes-always --no-auto-commits --no-gitignore --no-pretty --no-check-update --message {prompt}"
```

Double quotes around the whole spec are required so the shell passes it as one `--agent` argument. `--host` is a boolean switch that binds `0.0.0.0` (the QR code then prefers Tailscale, then LAN addresses); leave it off to stay on `127.0.0.1`, or use `--bind <addr>` for one specific interface. In the PWA, choose **Custom command…** in the New session sheet and paste the spec without the surrounding quotes.

#### Built-in profiles vs. these presets

The four built-in external profiles ship the same permission and sandbox flags as these presets. The main difference is how the prompt is delivered (stdin for the built-ins, appended argv for the presets) plus a few convenience flags:

- **claude** — both run print mode with `--permission-mode acceptEdits`. The built-in writes the prompt to stdin and closes it; the preset passes `--output-format text "<prompt>"` as arguments. Add `--permission-mode auto` (or `--allowedTools "Bash,Read,Edit"`) to either if the agent keeps hitting unapproved tools.
- **codex** — both run `codex exec --sandbox workspace-write --skip-git-repo-check`. The built-in also passes `-` and writes the prompt to stdin; the preset passes the prompt as an argument. Neither uses `--full-auto`: current Codex releases removed it, and older pocketagent builds and tutorials that still show it will fail. `--approve-for-me` routes approval requests through automatic review with the workspace-write sandbox; `--sandbox danger-full-access` removes the sandbox and belongs only in a disposable environment.
- **opencode** — both pass `--auto` so non-interactive runs are not denied every permission request; the preset adds an explicit `--format default`. Drop `--auto` (or add deny rules in your OpenCode config) if you want a locked-down run.
- **gemini** — both pass `--output-format text --approval-mode auto_edit --skip-trust`, so file edits are allowed while shell commands stay blocked. `--approval-mode yolo` approves everything (use it only in a sandbox), and `--approval-mode plan` or `default` makes the run read-only.
- **aider** — not built in. Use the custom spec above, or add a profile if you use it daily.

### Windows notes

- **`.cmd` shims need a shell.** npm-installed CLIs (`claude`, `codex`, `gemini`, and OpenCode 1.x) are batch shims named `<name>.cmd` on Windows, and `CreateProcess` cannot launch them directly. pocketagent already spawns agents through `cmd.exe` with every argument quoted on Windows (`buildWindowsCommandLine` in `src/agents.ts`), which is why the presets list the `.cmd` name in `windows_command`.
- **Shims add a second parsing layer.** A prompt that travels through a `.cmd` shim is re-parsed by `cmd.exe`, which expands `%VARIABLE%` even inside double quotes and handles newlines poorly, and by the shim's own argument re-quoting. Prompts containing `%`, `^`, `&`, `|`, `<`, `>`, or several lines can arrive mangled. Prefer native launchers when you can: `claude.exe` (native installer or WinGet), standalone `opencode.exe`, and `aider.exe` from pipx or uv skip the batch layer. Capability-wise, `Get-Command claude` (PowerShell) or `where claude` tells you which one wins on your `PATH`.
- **On Windows, prefer stdin for untrusted prompt text.** Prompt text passed as an argument through `cmd.exe` (OpenCode, Gemini, custom `{prompt}` specs) is not a hardened boundary against hostile prompt content, as `docs/SECURITY.md` explains. The stdin-based built-in profiles (`claude`, `codex`) avoid that layer entirely.
- **Install locations to know.** Claude Code's native installer puts `claude.exe` in `%USERPROFILE%\.local\bin`, and WinGet (`winget install Anthropic.ClaudeCode`) exposes `claude.exe` on `PATH`; npm global installs expose `%APPDATA%\npm\claude.cmd` instead. OpenCode 2 on Windows ships as a standalone `opencode.exe` zip (package-manager installs are not supported there). pipx puts `aider.exe` in `%USERPROFILE%\.local\bin`. If a command works in a terminal but pocketagent reports a spawn failure, run pocketagent from the same user account and check that the folder above is on `PATH`.

### Permissions and safety

Every external preset trades approval prompts for autonomy, because a one-shot process has nobody to answer a confirmation dialog. Know what each one allows before you point it at a real repository:

| Preset | Auto-approved | To tighten it | To loosen it (at your own risk) |
| --- | --- | --- | --- |
| claude | File edits (`acceptEdits`); other tools follow settings and allow rules | `--permission-mode default` or `dontAsk` plus `--allowedTools` | `--permission-mode auto` (classifier-reviewed), or `--permission-mode bypassPermissions` / `--dangerously-skip-permissions` |
| codex | Edits inside the workspace sandbox; commands run sandboxed | Remove `--sandbox workspace-write` for a read-only run | `--approve-for-me` (reviewed approvals) or `--sandbox danger-full-access` |
| opencode | Everything not explicitly denied (`--auto`) | Drop `--auto` and add deny rules in your OpenCode config | already at maximum — no further flags needed |
| gemini | File edits (`auto_edit`); shell and web tools stay blocked | `--approval-mode plan` (read-only) or `default` | `--approval-mode yolo` (also runs shell commands; combine with `--sandbox` if available) |
| aider | Every confirmation (`--yes-always`), including shell commands it proposes | Drop `--yes-always` for interactive use; an unattended one-shot run has nobody to answer confirmations | none needed |

A few habits keep this safe:

- **Start with `sim`.** It exercises the PWA, queue, Stop and Diff tab with zero risk and zero setup.
- **Work in a git repository and review before committing.** For real agents pocketagent builds the Diff tab from `git diff HEAD` in the session directory, so uncommitted changes are exactly what you see. (Aider's `--no-auto-commits` and `--no-gitignore` keep it from committing or editing `.gitignore`; Claude, Codex, OpenCode and Gemini leave edits uncommitted.) Outside a git repository the Diff tab shows a mock diff, so `git init` your project first if you want to review real changes.
- **Keep the server private.** Bind it to your LAN or reach it through Tailscale; never expose it to the public internet. The token is the only thing protecting an agent that can run commands.
- **Redact tokens and prompts** before pasting logs or screenshots into issues.

### Version drift: check your installed version's `--help`

Coding-agent CLIs change flags faster than documentation ages. The presets were checked against vendor documentation in **December 2026**, and even within the last year these things moved:

- Codex removed `--full-auto`; current docs point to `--sandbox workspace-write` or `--approve-for-me`.
- Gemini deprecated `--yolo` / `-y` in favour of `--approval-mode yolo`, added `stream-json` output, and grew a policy engine alongside approval modes.
- OpenCode 2 moved to the `@opencode/cli` npm package, ships Windows as a standalone zip, and accepts reasoning variants in the model string (`provider/model#high`) alongside `--variant`.
- Claude Code 2.1.302+ starts a bare `claude -p` run in Manual mode unless a permission mode is set, and added `auto` and `dontAsk` modes next to `acceptEdits`.

Before trusting any preset, run the relevant help command on the machine that will host the agent:

```bash
claude --help
codex exec --help
opencode run --help
gemini --help
aider --help
```

If a flag has changed, run the command once by hand with a harmless prompt, then update the JSON file, the notes, the table above, and the built-in profile if there is one. Open an **Agent adapter or CLI compatibility** issue if you want a second pair of eyes.

### Adding or updating a preset

1. Copy the closest file in `extras/agent-presets/` to `<agent>.json` and set `name` to `<agent>` (lowercase, no spaces).
2. Run the command by hand in a scratch git repository: `[command, ...args, "explain what this repository does"]`. Confirm it exits cleanly, edits files when asked, and prints a readable final answer. For value-taking flags, remember the prompt is appended at the very end.
3. Check it on Windows if you can: pick the `.cmd` shim or `.exe` that actually exists, and put it in `windows_command` / `windows_args`.
4. Decide the approval posture deliberately and spell it out in `notes` (what is auto-approved, what is blocked, how to change it).
5. Validate the JSON and keep the key order used by the other files:

   ```bash
   node -e "const fs=require('node:fs'); for (const f of fs.readdirSync('extras/agent-presets')) JSON.parse(fs.readFileSync('extras/agent-presets/' + f, 'utf8')); console.log('presets parse')"
   ```

6. Update the two tables in this README and open a pull request using the repository's pull request template.
