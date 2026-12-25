/**
 * Embedded PWA: single self-contained HTML document (inline CSS + JS), a
 * manifest and a service worker. Zero CDN, zero external assets.
 */

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>pocketagent · your agents in your pocket</title>
<meta name="description" content="Control Claude Code, Codex, OpenCode, Gemini CLI or any CLI agent from your phone over LAN or Tailscale.">
<meta name="theme-color" content="#070b11">
<meta name="color-scheme" content="dark">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="PocketAgent">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<style>
:root {
  --bg: #070b11;
  --bg-2: #0b131d;
  --panel: #101a27;
  --panel-2: #152233;
  --border: #1c2c42;
  --border-2: #2a4160;
  --text: #e8eef6;
  --muted: #8ea0b8;
  --faint: #5f728c;
  --mint: #5eead4;
  --mint-2: #2dd4bf;
  --blue: #60a5fa;
  --amber: #fbbf24;
  --red: #f87171;
  --red-2: #dc2626;
  --green: #4ade80;
  --radius: 14px;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", "Courier New", monospace;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { height: 100%; }
body {
  margin: 0;
  background:
    radial-gradient(1100px 520px at 80% -10%, rgba(45, 212, 191, 0.10), transparent 60%),
    radial-gradient(900px 480px at -10% 110%, rgba(96, 165, 250, 0.08), transparent 60%),
    var(--bg);
  color: var(--text);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 15px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  overscroll-behavior-y: none;
}
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
.hidden { display: none !important; }
#app { display: flex; flex-direction: column; height: 100vh; height: 100dvh; max-width: 920px; margin: 0 auto; }
.topbar {
  display: flex; align-items: center; gap: 10px;
  padding: calc(10px + env(safe-area-inset-top)) 14px 10px;
  border-bottom: 1px solid var(--border);
  background: rgba(7, 11, 17, 0.82);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  z-index: 30;
}
.brand {
  display: flex; align-items: center; gap: 8px; background: none; border: none; padding: 4px 2px;
  font-weight: 800; font-size: 16px; letter-spacing: -0.02em; color: var(--text); margin-right: auto;
}
.logo {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; border-radius: 9px;
  background: linear-gradient(160deg, rgba(94, 234, 212, 0.22), rgba(45, 212, 191, 0.06));
  border: 1px solid rgba(94, 234, 212, 0.4);
  color: var(--mint); font-family: var(--mono); font-size: 12px; font-weight: 700;
}
.conn {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
  color: var(--muted); padding: 5px 9px; border-radius: 999px; border: 1px solid var(--border);
  background: rgba(16, 26, 39, 0.7); white-space: nowrap;
}
.conn .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); }
.conn.live { color: #a7f3d0; border-color: rgba(74, 222, 128, 0.3); }
.conn.live .dot { background: var(--green); box-shadow: 0 0 8px rgba(74, 222, 128, 0.7); }
.conn.warn { color: #fde68a; border-color: rgba(251, 191, 36, 0.3); }
.conn.warn .dot { background: var(--amber); animation: blink 1s ease-in-out infinite; }
.conn.off .dot { background: var(--faint); }
@keyframes blink { 50% { opacity: 0.25; } }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 44px; padding: 0 16px; border-radius: 12px; border: 1px solid transparent;
  font-weight: 650; font-size: 14px; background: var(--panel-2); color: var(--text);
  transition: transform 0.06s ease, filter 0.15s ease, border-color 0.15s ease;
  white-space: nowrap;
}
.btn:active { transform: scale(0.97); }
.btn:disabled { opacity: 0.4; pointer-events: none; }
.btn.primary { background: linear-gradient(180deg, #7df5e2, #3ad9c3); color: #042f2e; box-shadow: 0 8px 22px rgba(45, 212, 191, 0.22); }
.btn.danger { background: linear-gradient(180deg, #f87171, #dc2626); color: #fff; box-shadow: 0 8px 20px rgba(220, 38, 38, 0.22); }
.btn.ghost { background: transparent; border-color: var(--border-2); color: var(--muted); }
.btn.sm { min-height: 36px; padding: 0 12px; font-size: 13px; border-radius: 10px; }
.btn.icon { min-width: 44px; padding: 0; font-size: 18px; }

#main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.view { flex: 1; min-height: 0; display: flex; flex-direction: column; }

/* Pairing */
#pairView { justify-content: center; align-items: stretch; padding: 28px 20px calc(28px + env(safe-area-inset-bottom)); gap: 12px; max-width: 440px; margin: 0 auto; width: 100%; }
.pair-hero { text-align: center; margin-bottom: 10px; }
.pair-hero .big { font-size: 30px; line-height: 1.1; margin: 0 0 8px; letter-spacing: -0.03em; }
.pair-hero p { margin: 0; color: var(--muted); font-size: 14px; }
#pairForm { display: flex; flex-direction: column; gap: 10px; }
#pairForm label { font-size: 13px; color: var(--muted); font-weight: 600; }
#tokenInput { min-height: 50px; border-radius: 13px; border: 1px solid var(--border-2); background: var(--panel); padding: 0 14px; font-size: 16px; outline: none; }
#tokenInput:focus { border-color: var(--mint-2); box-shadow: 0 0 0 3px rgba(45, 212, 191, 0.15); }
#pairError { color: #fecaca; background: rgba(220, 38, 38, 0.12); border: 1px solid rgba(248, 113, 113, 0.3); padding: 10px 12px; border-radius: 12px; font-size: 13px; }
.pair-hint { color: var(--faint); font-size: 12.5px; text-align: center; margin: 6px 0 0; line-height: 1.6; }
.pair-hint code { color: var(--mint); font-family: var(--mono); font-size: 12px; }

/* Session list */
.list-wrap { flex: 1; overflow-y: auto; padding: 16px 14px calc(28px + env(safe-area-inset-bottom)); }
.list-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
h1 { font-size: 23px; margin: 0; letter-spacing: -0.03em; }
.list-sub { color: var(--muted); font-size: 13px; margin: 0 0 14px; }
.session-card {
  width: 100%; text-align: left; display: flex; flex-direction: column; gap: 7px;
  background: linear-gradient(180deg, var(--panel), rgba(11, 19, 29, 0.92));
  border: 1px solid var(--border); border-radius: var(--radius);
  padding: 13px 14px; margin-bottom: 10px; min-height: 78px;
  transition: border-color 0.15s ease, transform 0.06s ease;
}
.session-card:active { transform: scale(0.992); border-color: var(--mint-2); }
.card-top { display: flex; align-items: center; gap: 10px; justify-content: space-between; }
.card-name { font-weight: 700; font-size: 15.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.card-meta { color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.empty { text-align: center; padding: 44px 18px; color: var(--muted); }
.empty .glyph { font-family: var(--mono); font-size: 34px; color: var(--mint); opacity: 0.85; margin-bottom: 12px; }
.empty h2 { margin: 0 0 6px; font-size: 18px; color: var(--text); }
.empty p { margin: 0 auto 18px; max-width: 330px; font-size: 14px; }

.pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em; border: 1px solid var(--border-2);
  background: rgba(16, 26, 39, 0.8); color: var(--muted); white-space: nowrap; flex: none;
}
.pill.working { color: var(--mint); border-color: rgba(94, 234, 212, 0.42); background: rgba(94, 234, 212, 0.09); }
.pill.error { color: #fca5a5; border-color: rgba(248, 113, 113, 0.42); background: rgba(248, 113, 113, 0.09); }
.pill.stopped, .pill.exited { color: #fde68a; border-color: rgba(251, 191, 36, 0.34); background: rgba(251, 191, 36, 0.07); }

/* Session view */
.sess-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--border); }
.sess-title { flex: 1; min-width: 0; }
#sessName { font-weight: 750; font-size: 15.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.meta { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tabs { display: flex; gap: 6px; padding: 6px 12px 0; border-bottom: 1px solid var(--border); background: rgba(7, 11, 17, 0.55); }
.tab {
  flex: 1; min-height: 42px; border: none; background: transparent; color: var(--muted);
  font-weight: 650; font-size: 14px; border-bottom: 2px solid transparent; margin-bottom: -1px;
}
.tab.active { color: var(--mint); border-bottom-color: var(--mint); }

.pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#terminalPane { overflow-y: auto; padding: 14px 12px 10px; overscroll-behavior: contain; }
#diffPane { overflow-y: auto; padding: 12px; gap: 10px; overscroll-behavior: contain; }
.stream { display: flex; flex-direction: column; gap: 10px; }
.row.user { display: flex; justify-content: flex-end; }
.bubble {
  max-width: 88%; padding: 10px 13px; border-radius: 17px 17px 5px 17px;
  background: linear-gradient(180deg, #2563eb, #1d4ed8); color: #f3f8ff;
  font-size: 15px; line-height: 1.45; white-space: pre-wrap; word-break: break-word;
  box-shadow: 0 8px 22px rgba(29, 78, 216, 0.24);
}
.block {
  background: #09111b; border: 1px solid var(--border); border-radius: 12px;
  padding: 10px 11px; font-family: var(--mono); font-size: 12.5px; line-height: 1.52;
  overflow-x: auto; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.02);
}
.block .ln { white-space: pre-wrap; word-break: break-word; min-height: 1.52em; }
.block .ln.stderr { color: #fca5a5; }
.sys { color: var(--faint); font-size: 12px; text-align: center; padding: 2px 10px; }
.working { display: flex; align-items: center; gap: 9px; color: var(--mint); font-size: 13px; font-weight: 600; padding: 8px 4px 2px; }
.pulse { width: 9px; height: 9px; border-radius: 50%; background: var(--mint); animation: pulse 1.3s ease-out infinite; }
@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgba(94, 234, 212, 0.55); }
  70% { box-shadow: 0 0 0 10px rgba(94, 234, 212, 0); }
  100% { box-shadow: 0 0 0 0 rgba(94, 234, 212, 0); }
}
.working .dots::after { content: ''; animation: dots 1.4s steps(4, end) infinite; }
@keyframes dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
.jump {
  position: sticky; bottom: 4px; align-self: center; margin-top: 8px;
  min-height: 38px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border-2);
  background: rgba(16, 26, 39, 0.96); color: var(--mint); font-weight: 650; font-size: 13px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}

.pending {
  padding: 7px 14px; border-top: 1px solid var(--border); background: rgba(251, 191, 36, 0.06);
  color: #fde68a; font-size: 12px; display: flex; flex-direction: column; gap: 4px; max-height: 96px; overflow-y: auto;
}
.pending-item { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.composer {
  display: flex; gap: 8px; align-items: flex-end;
  padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--border);
  background: rgba(7, 11, 17, 0.92); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
}
.composer textarea {
  flex: 1; resize: none; min-height: 48px; max-height: 140px; padding: 12px 13px;
  border-radius: 14px; border: 1px solid var(--border-2); background: var(--panel);
  font-size: 16px; line-height: 1.4; outline: none;
}
.composer textarea:focus { border-color: var(--mint-2); box-shadow: 0 0 0 3px rgba(45, 212, 191, 0.15); }
.composer textarea::placeholder { color: var(--faint); }
.composer .send { min-width: 78px; height: 48px; font-size: 15px; }

.diff-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.diff {
  margin: 0; background: #09111b; border: 1px solid var(--border); border-radius: 12px;
  padding: 9px 0; font-family: var(--mono); font-size: 12px; line-height: 1.55;
  overflow-x: auto; white-space: pre; flex: 1; min-height: 120px;
}
.diff .dl { display: block; padding: 0 12px; min-width: max-content; }
.diff .dl.add { color: #86efac; background: rgba(34, 197, 94, 0.10); }
.diff .dl.del { color: #fca5a5; background: rgba(239, 68, 68, 0.10); }
.diff .dl.hunk { color: #67e8f9; background: rgba(34, 211, 238, 0.06); }
.diff .dl.meta { color: var(--faint); }
.diff .dl.file { color: var(--amber); font-weight: 600; }

/* New session sheet */
.backdrop { position: fixed; inset: 0; background: rgba(2, 6, 12, 0.68); backdrop-filter: blur(2px); z-index: 40; }
.sheet {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 50;
  background: linear-gradient(180deg, #0e1826, #0a121d);
  border: 1px solid var(--border-2); border-bottom: none; border-radius: 22px 22px 0 0;
  padding: 8px 16px calc(18px + env(safe-area-inset-bottom));
  max-width: 920px; margin: 0 auto; max-height: 92dvh; overflow-y: auto;
  box-shadow: 0 -22px 60px rgba(0, 0, 0, 0.55);
}
.sheet-grab { width: 40px; height: 4px; border-radius: 999px; background: var(--border-2); margin: 4px auto 12px; }
.sheet h2 { margin: 0 0 4px; font-size: 19px; letter-spacing: -0.02em; }
.sheet label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); font-weight: 650; margin-top: 13px; }
.sheet input, .sheet select {
  min-height: 48px; border-radius: 12px; border: 1px solid var(--border-2); background: var(--panel);
  padding: 0 12px; font-size: 16px; color: var(--text); outline: none; font-weight: 400;
}
.sheet input:focus, .sheet select:focus { border-color: var(--mint-2); box-shadow: 0 0 0 3px rgba(45, 212, 191, 0.14); }
.sheet .hint { font-size: 12px; color: var(--faint); font-weight: 400; margin-top: 2px; }
.sheet-actions { display: flex; gap: 10px; margin-top: 20px; }
.sheet-actions .btn { flex: 1; min-height: 50px; font-size: 15px; }
#sheetError { margin-top: 12px; color: #fecaca; background: rgba(220, 38, 38, 0.12); border: 1px solid rgba(248, 113, 113, 0.3); padding: 10px 12px; border-radius: 12px; font-size: 13px; }

.toast {
  position: fixed; left: 50%; transform: translateX(-50%);
  bottom: calc(86px + env(safe-area-inset-bottom)); z-index: 80;
  background: #e8eef6; color: #0b1220; font-weight: 650; font-size: 13px;
  padding: 10px 15px; border-radius: 999px; box-shadow: 0 12px 34px rgba(0, 0, 0, 0.45);
  max-width: 88vw; text-align: center; pointer-events: none;
}

@media (min-width: 700px) {
  body { font-size: 15px; }
  .topbar { padding-left: 20px; padding-right: 20px; }
  .list-wrap { padding: 22px 20px 40px; }
  .sess-head { padding: 12px 16px; }
  #terminalPane { padding: 18px 16px 12px; }
  .composer { padding-left: 16px; padding-right: 16px; }
  .block { font-size: 13px; }
  .session-card:hover { border-color: var(--border-2); }
}
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; transition: none !important; }
}
</style>
</head>
<body>
<div id="app">
  <header class="topbar">
    <button id="homeBtn" class="brand" type="button" aria-label="pocketagent home">
      <span class="logo" aria-hidden="true">&gt;_</span><span>pocketagent</span>
    </button>
    <div id="conn" class="conn off" role="status" aria-live="polite"><span class="dot" aria-hidden="true"></span><span id="connText">offline</span></div>
    <button id="installBtn" class="btn ghost sm hidden" type="button">Install</button>
  </header>

  <main id="main">
    <section id="pairView" class="view hidden" aria-labelledby="pairTitle">
      <div class="pair-hero">
        <div class="logo" style="width:52px;height:52px;border-radius:15px;font-size:19px;margin:0 auto 14px" aria-hidden="true">&gt;_</div>
        <h1 id="pairTitle" class="big">Pair this device</h1>
        <p>Paste the token or the full URL from the QR code printed by <strong>pocketagent serve</strong> / <strong>pocketagent pair</strong>.</p>
      </div>
      <div id="pairError" class="hidden" role="alert"></div>
      <form id="pairForm" autocomplete="off">
        <label for="tokenInput">Access token or URL</label>
        <input id="tokenInput" name="token" type="text" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste token or http://…?token=…" required>
        <button class="btn primary" type="submit" style="min-height:50px;font-size:15px">Connect</button>
      </form>
      <p class="pair-hint">Run <code>pocketagent pair</code> on the PC to print a fresh QR code.<br>The token is stored only in this browser's local storage.</p>
    </section>

    <section id="listView" class="view hidden" aria-labelledby="listTitle">
      <div class="list-wrap">
        <div class="list-head">
          <h1 id="listTitle">Sessions</h1>
          <button id="newBtn" class="btn primary" type="button">+ New session</button>
        </div>
        <p class="list-sub">Your agents are at the desk. You are on the couch.</p>
        <div id="sessionList" role="list"></div>
        <div id="emptyList" class="empty hidden">
          <div class="glyph" aria-hidden="true">&gt;_</div>
          <h2>No sessions yet</h2>
          <p>Start your first agent. Pick the built-in demo to see live output, ANSI colors and a diff with zero setup.</p>
          <button id="emptyNewBtn" class="btn primary" type="button">Start an agent</button>
        </div>
      </div>
    </section>

    <section id="sessionView" class="view hidden" aria-label="Session">
      <div class="sess-head">
        <button id="backBtn" class="btn ghost icon" type="button" aria-label="Back to sessions">←</button>
        <div class="sess-title">
          <div id="sessName">Loading…</div>
          <div id="sessMeta" class="meta"></div>
        </div>
        <span id="sessStatus" class="pill"></span>
        <button id="stopBtn" class="btn danger sm" type="button" style="min-height:40px;padding:0 13px" disabled>Stop</button>
      </div>
      <div class="tabs" role="tablist">
        <button id="tabTerminal" class="tab active" type="button" role="tab" aria-selected="true">Terminal</button>
        <button id="tabDiff" class="tab" type="button" role="tab" aria-selected="false">Diff</button>
      </div>
      <div id="terminalPane" class="pane" role="tabpanel" aria-label="Terminal stream">
        <div id="stream" class="stream" aria-live="polite"></div>
        <div id="working" class="working hidden"><span class="pulse" aria-hidden="true"></span><span>Agent is working</span><span class="dots" aria-hidden="true"></span></div>
        <button id="jumpBtn" class="jump hidden" type="button">↓ Jump to latest</button>
      </div>
      <div id="diffPane" class="pane hidden" role="tabpanel" aria-label="Diff">
        <div class="diff-bar">
          <span id="diffSource" class="pill">diff</span>
          <button id="diffRefresh" class="btn ghost sm" type="button">Refresh</button>
        </div>
        <pre id="diffBody" class="diff"></pre>
      </div>
      <div id="pending" class="pending hidden" aria-live="polite"></div>
      <form id="promptForm" class="composer" autocomplete="off">
        <textarea id="promptInput" rows="1" placeholder="Message your agent…" enterkeyhint="send" aria-label="Prompt"></textarea>
        <button id="sendBtn" class="btn primary send" type="submit">Send</button>
      </form>
    </section>
  </main>
</div>

<div id="sheetBackdrop" class="backdrop hidden"></div>
<section id="newSheet" class="sheet hidden" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
  <div class="sheet-grab" aria-hidden="true"></div>
  <h2 id="sheetTitle">New session</h2>
  <label for="agentSelect">Agent
    <select id="agentSelect">
      <option value="sim">Sim · built-in demo (no key needed)</option>
      <option value="claude">Claude Code · claude -p</option>
      <option value="codex">Codex · codex exec (workspace-write)</option>
      <option value="opencode">OpenCode · opencode run --auto</option>
      <option value="gemini">Gemini CLI · gemini -p (auto_edit)</option>
      <option value="custom">Custom command…</option>
    </select>
  </label>
  <label id="customAgentWrap" class="hidden" for="customAgent">Custom command
    <input id="customAgent" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="e.g. node examples/line-bot.mjs or my-agent --flag">
    <span class="hint">Long-lived agents get prompts on stdin. Include {prompt} to pass the prompt as an argument per run.</span>
  </label>
  <label for="cwdInput">Working directory
    <input id="cwdInput" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder=".">
    <span class="hint">Relative paths resolve against the server's default directory.</span>
  </label>
  <label for="nameInput">Name <span class="hint" style="display:inline">(optional)</span>
    <input id="nameInput" type="text" maxlength="80" placeholder="Fix login bug">
  </label>
  <div id="sheetError" class="hidden" role="alert"></div>
  <div class="sheet-actions">
    <button id="cancelSheet" class="btn ghost" type="button">Cancel</button>
    <button id="createBtn" class="btn primary" type="button">Start agent</button>
  </div>
</section>

<div id="toast" class="toast hidden" role="status" aria-live="polite"></div>

<script>
(function () {
  'use strict';

  var TOKEN_KEY = 'pocketagent.token';
  var $ = function (id) { return document.getElementById(id); };
  var token = null;
  var deferredInstall = null;
  var toastTimer = null;
  var state = {
    info: null,
    sessions: [],
    current: null,
    currentId: null,
    lines: [],
    lastSeq: 0,
    es: null,
    reconnectTimer: null,
    reconnectDelay: 800,
    pollTimer: null,
    activeTab: 'terminal',
    pending: [],
    autoScroll: true,
    sheetOpen: false
  };

  // ---------------------------------------------------------------- helpers
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
    });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function relTime(ts) {
    var diff = Date.now() - ts;
    if (diff < 5000) return 'just now';
    if (diff < 60000) return Math.floor(diff / 1000) + 's ago';
    if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
    var d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function shortPath(p) {
    if (!p) return '';
    return p.length > 34 ? '…' + p.slice(p.length - 33) : p;
  }
  function statusLabel(s) {
    if (s.status === 'idle') return 'ready';
    return s.status;
  }
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2800);
  }
  function setConn(text, cls) {
    $('connText').textContent = text;
    $('conn').className = 'conn ' + cls;
  }
  function refreshInstallBtn() {
    var pairVisible = !$('pairView').classList.contains('hidden');
    $('installBtn').classList.toggle('hidden', !deferredInstall || pairVisible);
  }
  function showView(name) {
    var views = ['pairView', 'listView', 'sessionView'];
    for (var i = 0; i < views.length; i++) {
      $(views[i]).classList.toggle('hidden', views[i] !== name);
    }
    refreshInstallBtn();
  }
  function sheetError(msg) {
    var el = $('sheetError');
    if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = msg; el.classList.remove('hidden');
  }

  // -------------------------------------------------------------------- api
  function api(path, options) {
    options = options || {};
    var headers = { 'Authorization': 'Bearer ' + (token || '') };
    var init = { method: options.method || 'GET', headers: headers, cache: 'no-store' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (res.status === 401) {
          var unauth = new Error('unauthorized');
          unauth.unauthorized = true;
          throw unauth;
        }
        if (!res.ok) {
          var msg = (data && (data.message || data.error)) || ('Request failed (' + res.status + ')');
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  // ------------------------------------------------------------------- auth
  function initToken() {
    var params = new URLSearchParams(location.search);
    var fromUrl = params.get('token');
    if (fromUrl) {
      token = fromUrl;
      try { localStorage.setItem(TOKEN_KEY, fromUrl); } catch (e) {}
      params.delete('token');
      var qs = params.toString();
      var clean = location.pathname + (qs ? '?' + qs : '') + location.hash;
      try { history.replaceState(null, '', clean); } catch (e) {}
    } else {
      try { token = localStorage.getItem(TOKEN_KEY); } catch (e) { token = null; }
    }
  }
  function showPair(msg, clearStoredToken) {
    closeStream();
    state.currentId = null;
    state.current = null;
    if (clearStoredToken) {
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
      token = null;
    }
    showView('pairView');
    setConn('offline', 'off');
    var pe = $('pairError');
    if (msg) { pe.textContent = msg; pe.classList.remove('hidden'); }
    else { pe.textContent = ''; pe.classList.add('hidden'); }
  }

  // ------------------------------------------------------------------- boot
  function boot() {
    if (!token) { showPair('', false); return; }
    api('/api/info').then(function (info) {
      state.info = info;
      setConn('online', 'live');
      startPolling();
      return refreshSessions(true);
    }).then(function () {
      if (!token) return;
      route();
    }).catch(function (err) {
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and scan or paste a fresh one.', true);
        return;
      }
      // Offline or server unreachable: keep the token and show the shell with polling.
      showView('listView');
      setConn('offline', 'off');
      renderList();
      startPolling();
    });
  }

  function startPolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(function () {
      if (!token || state.currentId || document.hidden) return;
      if ($('pairView').classList.contains('hidden') === false) return;
      refreshSessions(true);
    }, 4000);
  }

  function refreshSessions(silent) {
    return api('/api/sessions').then(function (data) {
      state.sessions = (data && data.sessions) || [];
      if (!state.currentId) {
        setConn('online', 'live');
        renderList();
      }
      return state.sessions;
    }).catch(function (err) {
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return [];
      }
      if (!state.currentId) setConn('offline', 'off');
      if (!silent) toast('Could not load sessions');
      return [];
    });
  }

  // ------------------------------------------------------------------ views
  function route() {
    var h = location.hash || '';
    if (h.indexOf('#s=') === 0) {
      var id = '';
      try { id = decodeURIComponent(h.slice(3)); } catch (e) { id = ''; }
      if (id) { openSession(id); return; }
    }
    showList();
  }

  function navigateTo(id) {
    var target = '#s=' + encodeURIComponent(id);
    if (location.hash === target) route();
    else location.hash = target;
  }

  function showList() {
    closeStream();
    state.currentId = null;
    state.current = null;
    state.lines = [];
    state.lastSeq = 0;
    state.pending = [];
    document.title = 'pocketagent · your agents in your pocket';
    if (location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    }
    showView('listView');
    renderList();
    refreshSessions(true);
  }

  function renderList() {
    var list = $('sessionList');
    list.innerHTML = '';
    var sessions = state.sessions || [];
    $('emptyList').classList.toggle('hidden', sessions.length > 0);
    for (var i = 0; i < sessions.length; i++) {
      (function (s) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'session-card';
        card.setAttribute('role', 'listitem');
        card.setAttribute('data-id', s.id);
        var top = document.createElement('div');
        top.className = 'card-top';
        var name = document.createElement('div');
        name.className = 'card-name';
        name.textContent = s.name;
        var pill = document.createElement('span');
        pill.className = 'pill ' + s.status;
        pill.textContent = statusLabel(s) + (s.queueLength ? ' · ' + s.queueLength + ' queued' : '');
        top.appendChild(name);
        top.appendChild(pill);
        var meta = document.createElement('div');
        meta.className = 'card-meta';
        meta.textContent = s.agentLabel + ' · ' + shortPath(s.cwd) + ' · ' + relTime(s.lastActivity);
        card.appendChild(top);
        card.appendChild(meta);
        card.addEventListener('click', function () { navigateTo(s.id); });
        list.appendChild(card);
      })(sessions[i]);
    }
  }

  // --------------------------------------------------------------- sessions
  function renderSessionHeader() {
    var s = state.current;
    if (!s) return;
    $('sessName').textContent = s.name;
    $('sessMeta').textContent = s.agentLabel + ' · ' + shortPath(s.cwd) + ' · ' + s.id;
    var pill = $('sessStatus');
    pill.textContent = statusLabel(s) + (s.queueLength ? ' · ' + s.queueLength + ' queued' : '');
    pill.className = 'pill ' + s.status;
    $('working').classList.toggle('hidden', s.status !== 'working');
    $('stopBtn').disabled = !(s.status === 'working' || s.running || s.queueLength > 0);
    document.title = s.name + ' · pocketagent';
  }

  function closeStream() {
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
    if (state.es) {
      try { state.es.close(); } catch (e) {}
      state.es = null;
    }
  }

  function openSession(id) {
    if (!token) { showPair('', false); return; }
    closeStream();
    state.currentId = id;
    state.current = null;
    state.lines = [];
    state.lastSeq = 0;
    state.pending = [];
    state.autoScroll = true;
    state.reconnectDelay = 800;
    state.activeTab = 'terminal';
    $('stream').innerHTML = '';
    $('diffBody').innerHTML = '';
    $('diffSource').textContent = 'diff';
    $('diffSource').className = 'pill';
    $('sessName').textContent = 'Loading…';
    $('sessMeta').textContent = '';
    $('sessStatus').textContent = '';
    $('sessStatus').className = 'pill';
    $('working').classList.add('hidden');
    $('stopBtn').disabled = true;
    $('pending').classList.add('hidden');
    $('jumpBtn').classList.add('hidden');
    renderPending();
    setTab('terminal', true);
    showView('sessionView');

    api('/api/sessions/' + encodeURIComponent(id)).then(function (data) {
      if (state.currentId !== id) return;
      state.current = data.session;
      state.lines = data.lines || [];
      state.lastSeq = state.lines.length ? state.lines[state.lines.length - 1].seq : 0;
      renderSessionHeader();
      renderAllLines();
      connectStream(id);
    }).catch(function (err) {
      if (state.currentId !== id) return;
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return;
      }
      if (err && err.status === 404) {
        toast('Session not found');
        showList();
        return;
      }
      setConn('reconnecting', 'warn');
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(function () {
        state.reconnectTimer = null;
        if (state.currentId === id) openSession(id);
      }, 2000);
    });
  }

  function connectStream(id) {
    closeStream();
    if (state.currentId !== id) return;
    setConn('reconnecting', 'warn');
    var url = '/api/sessions/' + encodeURIComponent(id) + '/stream?token=' + encodeURIComponent(token || '') + '&since=' + (state.lastSeq || 0);
    var es;
    try { es = new EventSource(url); } catch (e) { scheduleReconnect(id); return; }
    state.es = es;

    es.addEventListener('open', function () {
      if (state.es !== es) return;
      state.reconnectDelay = 800;
      setConn('live', 'live');
    });
    es.addEventListener('line', function (ev) {
      if (state.es !== es) return;
      var line;
      try { line = JSON.parse(ev.data); } catch (e) { return; }
      if (!line || line.seq <= state.lastSeq) return;
      state.lastSeq = line.seq;
      state.lines.push(line);
      if (state.lines.length > 2200) state.lines.splice(0, state.lines.length - 2000);
      appendLine(line, false);
      if (line.stream === 'prompt' && line.promptId) removePending(line.promptId);
    });
    es.addEventListener('state', function (ev) {
      if (state.es !== es) return;
      var snap;
      try { snap = JSON.parse(ev.data); } catch (e) { return; }
      if (!snap || snap.id !== state.currentId) return;
      state.current = snap;
      if (snap.status === 'stopped' || snap.status === 'error') {
        if (state.pending.length) { state.pending = []; renderPending(); }
      }
      renderSessionHeader();
    });
    es.addEventListener('deleted', function () {
      if (state.es !== es) return;
      toast('Session deleted');
      showList();
    });
    es.addEventListener('shutdown', function () {
      if (state.es !== es) return;
      try { es.close(); } catch (e) {}
      state.es = null;
      if (state.currentId === id) { setConn('reconnecting', 'warn'); scheduleReconnect(id); }
    });
    es.onerror = function () {
      if (state.es !== es) return;
      try { es.close(); } catch (e) {}
      state.es = null;
      if (state.currentId !== id) return;
      setConn('reconnecting', 'warn');
      scheduleReconnect(id);
    };
  }

  function scheduleReconnect(id) {
    if (state.reconnectTimer || state.currentId !== id) return;
    var delay = state.reconnectDelay || 800;
    state.reconnectDelay = Math.min(6000, Math.round(delay * 1.6));
    state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      if (state.currentId !== id) return;
      // Reconcile via the REST API first: catches missed lines, 404s and expired tokens.
      api('/api/sessions/' + encodeURIComponent(id) + '?since=' + (state.lastSeq || 0)).then(function (data) {
        if (state.currentId !== id) return;
        state.current = data.session;
        renderSessionHeader();
        var fresh = data.lines || [];
        for (var i = 0; i < fresh.length; i++) {
          var ln = fresh[i];
          if (ln.seq > state.lastSeq) {
            state.lastSeq = ln.seq;
            state.lines.push(ln);
            appendLine(ln, false);
            if (ln.stream === 'prompt' && ln.promptId) removePending(ln.promptId);
          }
        }
        connectStream(id);
      }).catch(function (err) {
        if (state.currentId !== id) return;
        if (err && err.unauthorized) {
          showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
          return;
        }
        if (err && err.status === 404) {
          toast('Session no longer exists');
          showList();
          return;
        }
        scheduleReconnect(id);
      });
    }, delay);
  }

  // ----------------------------------------------------------------- stream
  function renderAllLines() {
    $('stream').innerHTML = '';
    for (var i = 0; i < state.lines.length; i++) appendLine(state.lines[i], true);
    state.autoScroll = true;
    var pane = $('terminalPane');
    pane.scrollTop = pane.scrollHeight;
    $('jumpBtn').classList.add('hidden');
  }

  function appendLine(line, bulk) {
    var stream = $('stream');
    var last = stream.lastElementChild;
    if (line.stream === 'prompt') {
      var row = document.createElement('div');
      row.className = 'row user';
      var bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = line.text;
      row.appendChild(bubble);
      stream.appendChild(row);
    } else if (line.stream === 'system') {
      var sys = document.createElement('div');
      sys.className = 'sys';
      sys.textContent = line.text;
      stream.appendChild(sys);
    } else {
      var block;
      if (last && last.classList.contains('block')) {
        block = last;
      } else {
        block = document.createElement('div');
        block.className = 'block';
        stream.appendChild(block);
      }
      var ln = document.createElement('div');
      ln.className = 'ln' + (line.stream === 'stderr' ? ' stderr' : '');
      if (line.html) ln.innerHTML = line.html;
      else ln.textContent = line.text === '' ? '\\u00a0' : line.text;
      block.appendChild(ln);
    }
    if (!bulk) {
      if (state.autoScroll) {
        var pane = $('terminalPane');
        pane.scrollTop = pane.scrollHeight;
      } else {
        $('jumpBtn').classList.remove('hidden');
      }
    }
  }

  function scrollToLatest() {
    state.autoScroll = true;
    var pane = $('terminalPane');
    pane.scrollTop = pane.scrollHeight;
    $('jumpBtn').classList.add('hidden');
  }

  function renderPending() {
    var el = $('pending');
    el.innerHTML = '';
    var show = state.activeTab === 'terminal' && state.pending.length > 0;
    el.classList.toggle('hidden', !show);
    for (var i = 0; i < state.pending.length; i++) {
      var row = document.createElement('div');
      row.className = 'pending-item';
      var text = state.pending[i].text.replace(/\\s+/g, ' ');
      row.textContent = 'Queued #' + (i + 1) + ' · ' + (text.length > 92 ? text.slice(0, 91) + '…' : text);
      el.appendChild(row);
    }
  }
  function addPending(promptId, text) {
    state.pending.push({ promptId: promptId, text: text });
    renderPending();
  }
  function removePending(promptId) {
    var before = state.pending.length;
    state.pending = state.pending.filter(function (p) { return p.promptId !== promptId; });
    if (state.pending.length !== before) renderPending();
  }

  // ---------------------------------------------------------------- tabs/diff
  function setTab(tab, skipLoad) {
    state.activeTab = tab;
    var isDiff = tab === 'diff';
    $('tabTerminal').classList.toggle('active', !isDiff);
    $('tabDiff').classList.toggle('active', isDiff);
    $('tabTerminal').setAttribute('aria-selected', isDiff ? 'false' : 'true');
    $('tabDiff').setAttribute('aria-selected', isDiff ? 'true' : 'false');
    $('terminalPane').classList.toggle('hidden', isDiff);
    $('diffPane').classList.toggle('hidden', !isDiff);
    renderPending();
    if (isDiff) { if (!skipLoad) loadDiff(); }
    else if (state.autoScroll) scrollToLatest();
  }

  function loadDiff() {
    var id = state.currentId;
    if (!id) return;
    var body = $('diffBody');
    var src = $('diffSource');
    src.textContent = 'loading…';
    src.className = 'pill';
    body.innerHTML = '<span class="dl meta">Loading diff…</span>';
    api('/api/sessions/' + encodeURIComponent(id) + '/diff').then(function (data) {
      if (state.currentId !== id) return;
      renderDiff(data);
    }).catch(function (err) {
      if (state.currentId !== id) return;
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return;
      }
      src.textContent = 'error';
      src.className = 'pill error';
      body.innerHTML = '<span class="dl meta">Could not load diff: ' + esc(err && err.message ? err.message : 'error') + '</span>';
    });
  }

  function renderDiff(data) {
    var src = $('diffSource');
    var body = $('diffBody');
    var files = data.filesChanged || 0;
    src.textContent = (data.source === 'git' ? 'git diff' : 'mock diff') + ' · ' + files + (files === 1 ? ' file' : ' files') + (data.truncated ? ' · truncated' : '');
    src.className = 'pill ' + (data.source === 'git' ? 'working' : '');
    if (!data.diff) {
      body.innerHTML = '<span class="dl meta">' + (data.isRepo ? 'Working tree clean — no changes yet.' : 'No diff yet. Send a prompt and check again.') + '</span>';
      return;
    }
    var lines = data.diff.split('\\n');
    var frag = document.createDocumentFragment();
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i];
      var cls = 'dl';
      if (t.indexOf('diff --git ') === 0 || t.indexOf('index ') === 0 || t.indexOf('new file mode') === 0 || t.indexOf('deleted file mode') === 0) cls += ' meta';
      else if (t.indexOf('+++ ') === 0 || t.indexOf('--- ') === 0) cls += ' file';
      else if (t.indexOf('@@') === 0) cls += ' hunk';
      else if (t.charAt(0) === '+') cls += ' add';
      else if (t.charAt(0) === '-') cls += ' del';
      var span = document.createElement('span');
      span.className = cls;
      span.textContent = t === '' ? ' ' : t;
      frag.appendChild(span);
    }
    body.innerHTML = '';
    body.appendChild(frag);
  }

  // ---------------------------------------------------------------- compose
  function autoGrow() {
    var ta = $('promptInput');
    ta.style.height = 'auto';
    ta.style.height = Math.min(140, Math.max(48, ta.scrollHeight)) + 'px';
  }

  function submitPrompt() {
    var ta = $('promptInput');
    var text = ta.value.trim();
    var id = state.currentId;
    if (!text || !id) return;
    var btn = $('sendBtn');
    btn.disabled = true;
    api('/api/sessions/' + encodeURIComponent(id) + '/prompt', { method: 'POST', body: { prompt: text } }).then(function (data) {
      if (state.currentId !== id) return;
      ta.value = '';
      autoGrow();
      if (data.session) {
        state.current = data.session;
        renderSessionHeader();
      }
      if (data.position > 0) addPending(data.promptId, text);
      if (state.activeTab !== 'terminal') setTab('terminal', true);
      if (!state.es) connectStream(id);
      else if (state.autoScroll) scrollToLatest();
    }).catch(function (err) {
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return;
      }
      toast('Could not send: ' + (err && err.message ? err.message : 'error'));
    }).then(function () { btn.disabled = false; });
  }

  function stopCurrent() {
    var id = state.currentId;
    if (!id) return;
    var btn = $('stopBtn');
    btn.disabled = true;
    api('/api/sessions/' + encodeURIComponent(id) + '/stop', { method: 'POST', body: {} }).then(function (data) {
      if (state.currentId !== id) return;
      state.pending = [];
      renderPending();
      if (data.session) {
        state.current = data.session;
        renderSessionHeader();
      }
      toast(data.cleared ? 'Stopped · cleared ' + data.cleared + ' queued' : 'Stopped');
    }).catch(function (err) {
      if (err && err.unauthorized) {
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return;
      }
      toast('Stop failed: ' + (err && err.message ? err.message : 'error'));
      renderSessionHeader();
    });
  }

  // ------------------------------------------------------------------ sheet
  function syncAgentFields() {
    $('customAgentWrap').classList.toggle('hidden', $('agentSelect').value !== 'custom');
  }
  function openSheet() {
    sheetError('');
    if (!$('cwdInput').value) $('cwdInput').value = (state.info && state.info.defaultCwd) || '.';
    if (state.info && state.info.defaultAgent) {
      var sel = $('agentSelect');
      sel.value = state.info.defaultAgent;
      if (!sel.value) sel.value = 'sim';
    }
    syncAgentFields();
    $('sheetBackdrop').classList.remove('hidden');
    $('newSheet').classList.remove('hidden');
    state.sheetOpen = true;
  }
  function closeSheet() {
    state.sheetOpen = false;
    $('sheetBackdrop').classList.add('hidden');
    $('newSheet').classList.add('hidden');
  }
  function createSessionFromSheet() {
    var agent = $('agentSelect').value;
    if (agent === 'custom') {
      agent = $('customAgent').value.trim();
      if (!agent) { sheetError('Enter the command to run for the custom agent.'); return; }
    }
    var cwd = $('cwdInput').value.trim();
    var name = $('nameInput').value.trim();
    var payload = { agent: agent };
    if (cwd) payload.cwd = cwd;
    if (name) payload.name = name;
    var btn = $('createBtn');
    btn.disabled = true;
    btn.textContent = 'Starting…';
    api('/api/sessions', { method: 'POST', body: payload }).then(function (data) {
      btn.disabled = false;
      btn.textContent = 'Start agent';
      closeSheet();
      $('nameInput').value = '';
      state.sessions.unshift(data.session);
      navigateTo(data.session.id);
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = 'Start agent';
      if (err && err.unauthorized) {
        closeSheet();
        showPair('That token was rejected. Run pocketagent pair on the PC and paste a fresh one.', true);
        return;
      }
      sheetError(err && err.message ? err.message : 'Could not create session');
    });
  }

  // ----------------------------------------------------------------- events
  $('pairForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var raw = $('tokenInput').value.trim();
    if (!raw) return;
    var value = raw;
    if (raw.indexOf('token=') !== -1) {
      try {
        var parsed = new URL(raw);
        value = parsed.searchParams.get('token') || raw;
      } catch (e) {
        var m = /[?&]token=([^&#]+)/.exec(raw);
        if (m) value = decodeURIComponent(m[1]);
      }
    }
    token = value;
    try { localStorage.setItem(TOKEN_KEY, value); } catch (e) {}
    $('tokenInput').value = '';
    boot();
  });

  $('homeBtn').addEventListener('click', function () {
    if (!token) return;
    if (state.currentId) showList();
    else if (!$('pairView').classList.contains('hidden')) return;
  });
  $('newBtn').addEventListener('click', openSheet);
  $('emptyNewBtn').addEventListener('click', openSheet);
  $('cancelSheet').addEventListener('click', closeSheet);
  $('sheetBackdrop').addEventListener('click', closeSheet);
  $('agentSelect').addEventListener('change', syncAgentFields);
  $('createBtn').addEventListener('click', createSessionFromSheet);

  $('backBtn').addEventListener('click', function () {
    if (location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    }
    showList();
  });

  $('tabTerminal').addEventListener('click', function () { setTab('terminal'); });
  $('tabDiff').addEventListener('click', function () { setTab('diff'); });
  $('diffRefresh').addEventListener('click', function () { loadDiff(); });
  $('jumpBtn').addEventListener('click', scrollToLatest);

  $('terminalPane').addEventListener('scroll', function () {
    var pane = $('terminalPane');
    var near = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 90;
    state.autoScroll = near;
    if (near) $('jumpBtn').classList.add('hidden');
  });

  $('promptForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    submitPrompt();
  });
  $('promptInput').addEventListener('input', autoGrow);
  $('promptInput').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      var fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
      if (fine) {
        ev.preventDefault();
        submitPrompt();
      }
    }
  });
  $('stopBtn').addEventListener('click', stopCurrent);

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && state.sheetOpen) closeSheet();
  });

  window.addEventListener('hashchange', route);
  window.addEventListener('online', function () {
    if (token && !state.currentId) refreshSessions(true);
  });
  window.addEventListener('offline', function () {
    setConn('offline', 'off');
  });

  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    deferredInstall = ev;
    refreshInstallBtn();
  });
  $('installBtn').addEventListener('click', function () {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.then(function () {
      deferredInstall = null;
      refreshInstallBtn();
    }).catch(function () {
      deferredInstall = null;
      refreshInstallBtn();
    });
  });
  window.addEventListener('appinstalled', function () {
    deferredInstall = null;
    refreshInstallBtn();
    toast('Installed to home screen');
  });

  // ------------------------------------------------------------------- init
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }
  initToken();
  boot();
})();
</script>
</body>
</html>
`;

const MANIFEST = {
  name: 'PocketAgent',
  short_name: 'PocketAgent',
  description: 'Your coding agents in your pocket — control Claude Code, Codex, OpenCode, Gemini CLI or any CLI agent from your phone.',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'any',
  background_color: '#070b11',
  theme_color: '#070b11',
  categories: ['developer', 'productivity', 'utilities'],
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

let manifestCache: string | null = null;
let htmlCache: string | null = null;

export function getIndexHtml(): string {
  if (htmlCache === null) htmlCache = INDEX_HTML;
  return htmlCache;
}

export function getManifestJson(): string {
  if (manifestCache === null) manifestCache = JSON.stringify(MANIFEST, null, 2);
  return manifestCache;
}

export const SW_JS = `/* pocketagent service worker: offline shell, never caches /api */
const CACHE = 'pocketagent-shell-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // live API and SSE always hit the network

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const type = (res.headers.get('content-type') || '').toLowerCase();
          // Only a successful HTML shell may replace the cached '/' fallback; never cache
          // 404s, JSON/API responses, redirects or other non-shell navigations.
          if (res.ok && res.status === 200 && type.startsWith('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;
