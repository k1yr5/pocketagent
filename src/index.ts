export { ansiToHtml, escapeHtml, stripAnsi, xterm256ToHex } from './ansi.js';
export {
  buildWindowsCommandLine,
  describeAgentProfile,
  KNOWN_AGENTS,
  KNOWN_PROFILES,
  parseCommandLine,
  quoteWindowsArg,
  resolveAgentProfile,
  type AgentProfile,
  type KnownAgent,
} from './agents.js';
export { extractToken, generateToken, maskToken, timingSafeTokenEqual } from './auth.js';
export {
  countDiffFiles,
  getDiffForCwd,
  getGitDiff,
  isGitRepo,
  mockDiffResult,
  runGit,
  truncateDiff,
  type DiffResult,
  type GitDiffResult,
  type MockDiffResult,
} from './diff.js';
export { HttpError, PocketAgentError, SessionNotFoundError } from './errors.js';
export { createIconPng, getIconPng, ICON_SVG } from './icons.js';
export {
  DEFAULT_INTERACTIVE_IDLE_MS,
  DEFAULT_INTERACTIVE_STARTUP_MS,
  DEFAULT_MAX_BUFFER_LINES,
  LineSplitter,
  MAX_PROMPT_CHARS,
  SessionManager,
  type SessionManagerOptions,
} from './manager.js';
export {
  buildAccessUrls,
  isLoopbackHost,
  isPrivateLanIp,
  isTailscaleIp,
  isWildcardHost,
  listNetworkAddresses,
  normalizePublicUrl,
  type AccessUrls,
  type NetworkAddress,
} from './network.js';
export { getIndexHtml, getManifestJson, SW_JS } from './pwa.js';
export { renderQr } from './qr.js';
export { RateLimiter, type RateLimitResult } from './rate-limit.js';
export { startServer, type PocketAgentServer, type ServeOptions } from './server.js';
export { buildSimScript, DEFAULT_SIM_DELAY_MS, MOCK_DIFF } from './sim.js';
export {
  expandHome,
  findStateDir,
  readServerState,
  removeServerState,
  serverStatePath,
  writeServerState,
  type ServerState,
} from './state.js';
export type {
  AgentKind,
  AgentMode,
  CreateSessionInput,
  DiffResponse,
  LineStream,
  OutputLine,
  PromptResult,
  SessionDetail,
  SessionEvent,
  SessionListener,
  SessionSnapshot,
  SessionStatus,
  StopResult,
} from './types.js';
export { NAME, TAGLINE, VERSION } from './version.js';
