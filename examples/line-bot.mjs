#!/usr/bin/env node
/**
 * pocketagent example: a tiny long-lived CLI agent driven over stdin/stdout.
 *
 *   pocketagent serve --agent "node examples/line-bot.mjs"
 *
 * It reads one prompt per line from stdin, streams a scripted reply with a
 * little ANSI color and exits cleanly on SIGTERM. Use it as a template for
 * wrapping any interactive CLI that reads lines from stdin.
 */
import readline from 'node:readline';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const out = (line = '') => process.stdout.write(`${line}\n`);

async function respond(prompt) {
  const safe = prompt.replace(/\s+/g, ' ').trim().slice(0, 72);
  out(`${CYAN}⏺${RESET} ${BOLD}line-bot${RESET} received: "${safe}"`);
  await sleep(180);
  out(`  ${DIM}├${RESET} reading context ${DIM}(2 files)${RESET}`);
  out(`  ${DIM}└${RESET} ${YELLOW}examples/line-bot.mjs${RESET}`);
  await sleep(220);
  out(`${CYAN}⏺${RESET} ${BOLD}Plan${RESET}`);
  out(`  ${DIM}1.${RESET} restate the request as a checklist`);
  out(`  ${DIM}2.${RESET} pretend to edit code and run tests`);
  out(`  ${DIM}3.${RESET} hand control back for the next prompt`);
  await sleep(240);
  out(`  ${GREEN}✓${RESET} checks passed ${DIM}(simulated, 0.3s)${RESET}`);
  out(`${GREEN}✔ Done${RESET} — this is a demo reply. Replace line-bot.mjs with your own agent.`);
}

async function main() {
  out(`${DIM}line-bot ready${RESET} · send a prompt from pocketagent`);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  for await (const line of rl) {
    const prompt = line.trim();
    if (prompt === '') continue;
    if (prompt === '/exit' || prompt === 'exit') break;
    await respond(prompt);
  }
}

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

main().catch((err) => {
  process.stderr.write(`line-bot error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
