# Summary

<!-- What does this pull request change, and why? One short paragraph is enough. -->

## Related issue

<!-- e.g. Closes #12, Relates to #34. Write "none" if there is no issue. -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Agent adapter / preset update (CLI flags changed)
- [ ] Documentation or extras only
- [ ] Refactor or chore (no user-visible behaviour change)

## How was this tested?

<!--
List the commands you ran and what you checked by hand. Be specific.
Example:
- `npm test` (passes locally on Windows 11, Node 20.19)
- `node dist/src/cli.js serve --agent sim`, scanned the QR code from an iPhone on the same LAN
- Queued three prompts while the sim agent was working, then pressed Stop; queue cleared and status returned to idle
- Switched to `--agent "aider --yes-always --message {prompt}"` and verified the Diff tab
-->

- [ ] `npm test` passes locally
- [ ] I tested the user-facing flow by hand (describe it above; mention device and browser for UI changes)

## Checklist

- [ ] My change is limited to the files it needs to touch; I did not commit `dist/`, `.pocketagent/`, `node_modules/`, `.env` files or logs.
- [ ] I added or updated tests for behaviour changes where practical (`test/*.test.ts`).
- [ ] I updated the docs (`README.md`, `extras/`, `SECURITY.md`) when flags, defaults or agent presets changed.
- [ ] I added a line under `Unreleased` in `CHANGELOG.md` for user-visible changes.
- [ ] Security reviewed: no tokens, API keys or private code in the diff or logs; pairing-token checks, path validation and rate limits still hold; nothing new is exposed beyond the LAN/Tailscale boundary without an explicit, documented opt-in.
- [ ] Windows considered: commands, paths and `.cmd` shims still work (or the change is platform-neutral).
- [ ] Mobile considered: the PWA still works at a 390 px viewport, touch targets are usable, and no horizontal scrolling was introduced (for UI changes).
- [ ] All user-facing text and comments are in English.

## Screenshots or recordings (UI changes)

<!-- Before/after screenshots at a phone viewport are very welcome. Redact tokens, names and paths. -->

## Notes for reviewers

<!--
Anything the reviewer should know: trade-offs, follow-up work, breaking changes, flags that need
re-checking against a new CLI release, or open questions.
-->
