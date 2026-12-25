#!/usr/bin/env node
import { runCli } from './cli-run.js';

runCli(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
    // Allow stdout to flush; long-lived handles (servers, SSE) are closed by the commands.
  },
  (err: unknown) => {
    console.error('[pocketagent] fatal:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  },
);
