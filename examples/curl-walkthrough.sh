#!/bin/sh
# Walk through the pocketagent HTTP API with nothing but curl and node.
#
# 1. In one terminal:  pocketagent serve --agent sim --port 8787
# 2. Copy the token from the banner, then:
#      POCKETAGENT_TOKEN=<token> sh examples/curl-walkthrough.sh
#
# Optional: POCKETAGENT_URL=http://127.0.0.1:8787 (default)
set -eu

API="${POCKETAGENT_URL:-http://127.0.0.1:8787}"
TOKEN="${POCKETAGENT_TOKEN:?Set POCKETAGENT_TOKEN to the token printed by `pocketagent serve`}"
AUTH="Authorization: Bearer $TOKEN"
JSON="Content-Type: application/json"

json_field() {
  # json_field <dotted.path>  — reads JSON on stdin and prints the value.
  node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let v = JSON.parse(s);
      for (const k of process.argv[1].split(".")) v = v == null ? v : v[k];
      process.stdout.write(typeof v === "object" ? JSON.stringify(v) : String(v));
    });
  ' "$1"
}

step() {
  printf '\n\033[36m== %s\033[0m\n' "$1"
}

step "health (public)"
curl -fsS "$API/api/health"
printf '\n'

step "unauthenticated request is rejected"
curl -sS -o /dev/null -w 'HTTP %{http_code}\n' "$API/api/sessions"

step "create a sim session"
SESSION_JSON="$(curl -fsS -X POST "$API/api/sessions" -H "$AUTH" -H "$JSON" \
  -d '{"agent":"sim","name":"curl walkthrough"}')"
echo "$SESSION_JSON"
SESSION_ID="$(printf '%s' "$SESSION_JSON" | json_field session.id)"

step "send a prompt"
curl -fsS -X POST "$API/api/sessions/$SESSION_ID/prompt" -H "$AUTH" -H "$JSON" \
  -d '{"prompt":"Add an excited option to greet()"}'
printf '\n'

step "stream SSE for ~4 seconds (curl -N; the sim agent finishes in about 1s)"
# EventSource can't send headers, so SSE also accepts ?token=. Here we use the
# Authorization header and stop with --max-time because SSE stays open.
curl -fsSN --max-time 4 "$API/api/sessions/$SESSION_ID/stream?since=0" -H "$AUTH" || true

step "diff (sim sessions expose the mock diff they wrote)"
curl -fsS "$API/api/sessions/$SESSION_ID/diff" -H "$AUTH" | json_field diff
printf '\n'

step "stop the session"
curl -fsS -X POST "$API/api/sessions/$SESSION_ID/stop" -H "$AUTH" -H "$JSON" -d '{}'
printf '\n'

step "list sessions"
curl -fsS "$API/api/sessions" -H "$AUTH"
printf '\n'

step "delete the session"
curl -fsS -X DELETE "$API/api/sessions/$SESSION_ID" -H "$AUTH"
printf '\n'
