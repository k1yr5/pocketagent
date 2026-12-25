#!/usr/bin/env node
/**
 * pocketagent example: a one-shot agent that takes the prompt as an argument.
 *
 *   pocketagent serve --agent "node examples/oneshot-agent.mjs \"{prompt}\""
 *
 * Every prompt spawns a fresh process; the prompt is substituted for {prompt}
 * inside the quoted argument so spaces survive both POSIX shells and cmd.exe.
 */
const prompt = process.argv.slice(2).join(' ') || '';

if (!prompt) {
  process.stderr.write('usage: oneshot-agent.mjs "<prompt>"\n');
  process.exit(2);
}

const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

console.log(`${CYAN}⏺${RESET} oneshot-agent pid ${process.pid}`);
console.log(`${CYAN}⏺${RESET} prompt: ${prompt}`);
await wait(250);
console.log(`  ${GREEN}+${RESET} drafted a reply for ${DIM}${prompt.length}${RESET} characters of input`);
await wait(200);
console.log(`${GREEN}✔ Done${RESET} — process exits after this prompt; the next prompt starts a fresh one.`);
