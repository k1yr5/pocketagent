import { stripAnsi } from './ansi.js';

export const DEFAULT_SIM_DELAY_MS = 70;

/** A realistic unified diff written by the sim agent so the Diff tab works with zero setup. */
export const MOCK_DIFF: string = [
  'diff --git a/src/greeting.ts b/src/greeting.ts',
  'index 3f9a1c2..8b2d4e1 100644',
  '--- a/src/greeting.ts',
  '+++ b/src/greeting.ts',
  '@@ -1,5 +1,14 @@',
  '-export function greet(name: string): string {',
  '-  return `Hello, ${name}!`;',
  '+export interface GreetOptions {',
  '+  excited?: boolean;',
  '+}',
  '+',
  '+export function greet(name: string, options: GreetOptions = {}): string {',
  '+  const trimmed = name.trim() || "world";',
  '+  const mark = options.excited ? "!" : ".";',
  '+  return `Hello, ${trimmed}${mark}`;',
  ' }',
  'diff --git a/test/greeting.test.ts b/test/greeting.test.ts',
  'new file mode 100644',
  'index 0000000..c1d2e3f',
  '--- /dev/null',
  '+++ b/test/greeting.test.ts',
  '@@ -0,0 +1,8 @@',
  '+import { greet } from "../src/greeting";',
  '+',
  '+test("greets by name", () => {',
  '+  expect(greet("Ada")).toBe("Hello, Ada.");',
  '+  expect(greet("Ada", { excited: true })).toBe("Hello, Ada!");',
  '+  expect(greet("  ")).toBe("Hello, world.");',
  '+});',
  '',
].join('\n');

/** Keeps a user prompt safe to echo inside a colored sim output line. */
export function sanitizePromptForDisplay(prompt: string, maxLength = 72): string {
  const plain = stripAnsi(prompt)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, Math.max(0, maxLength - 1))}…`;
}

const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';

/**
 * Builds the scripted response of the sim agent. Lines intentionally contain
 * ANSI SGR codes so the ANSI→HTML pipeline is exercised end to end.
 */
export function buildSimScript(prompt: string): string[] {
  const safe = sanitizePromptForDisplay(prompt);
  return [
    `${DIM}● sim agent${RESET} · demo workspace · offline · no API key`,
    `${CYAN}⏺${RESET} Reading prompt: "${safe}"`,
    `${CYAN}⏺${RESET} Exploring repository ${DIM}(2 files)${RESET}`,
    `  ${DIM}└${RESET} src/greeting.ts`,
    `  ${DIM}└${RESET} test/greeting.test.ts`,
    `${CYAN}⏺${RESET} ${BOLD}Update${RESET}(${YELLOW}src/greeting.ts${RESET})`,
    `  ${RED}-${RESET} export function greet(name: string): string {`,
    `  ${RED}-${RESET}   return \`Hello, \${name}!\`;`,
    `  ${GREEN}+${RESET} export interface GreetOptions { excited?: boolean }`,
    `  ${GREEN}+${RESET} export function greet(name: string, options: GreetOptions = {}): string {`,
    `  ${GREEN}+${RESET}   const mark = options.excited ? "!" : ".";`,
    `  ${GREEN}+${RESET}   return \`Hello, \${name.trim() || "world"}\${mark}\`;`,
    `${CYAN}⏺${RESET} ${BOLD}Update${RESET}(${YELLOW}test/greeting.test.ts${RESET})`,
    `  ${GREEN}+${RESET} expect(greet("Ada", { excited: true })).toBe("Hello, Ada!");`,
    `${CYAN}⏺${RESET} ${BOLD}Bash${RESET}(${YELLOW}npm test${RESET})`,
    `  ${GREEN}✓${RESET} 14 passed, 0 failed ${DIM}(0.9s)${RESET}`,
    `${GREEN}✔ Done${RESET} — 2 files changed, ${GREEN}+12${RESET} ${RED}−3${RESET} · demo diff ready in the Diff tab`,
  ];
}
