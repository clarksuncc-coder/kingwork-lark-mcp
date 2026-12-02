#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${MCP_AUTH_TOKEN:?Set MCP_AUTH_TOKEN in .env}"
BASE="${VERIFY_BASE:-http://127.0.0.1:${GATEWAY_PORT:-3200}}"
MCP_URL="${BASE}/mcp"
USER_ID="${VERIFY_USER_ID:-verify-user-1}"
USER_HDR="${KINGWORK_USER_HEADER:-x-kingwork-user-id}"

echo "==> GET ${BASE}/health"
curl -sfS "${BASE}/health"
echo

echo "==> POST initialize (expect 401 without token)"
CODE=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$MCP_URL" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"1"}}}')
echo "noauth HTTP $CODE (expect 401)"
[[ "$CODE" == "401" ]] || echo "WARN: expected 401"

echo "==> POST with Bearer but no user header (expect 400)"
CODE=$(curl -sS -o /tmp/kw-lark-nouser.json -w "%{http_code}" -X POST "$MCP_URL" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer ${MCP_AUTH_TOKEN}" \
  -d '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"1"}}}')
echo "nouser HTTP $CODE (expect 400)"
cat /tmp/kw-lark-nouser.json; echo

echo "==> oauth status for ${USER_ID}"
curl -sS "${BASE}/oauth/status?user_id=${USER_ID}" \
  -H "Authorization: Bearer ${MCP_AUTH_TOKEN}"
echo

HDR=(-H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer ${MCP_AUTH_TOKEN}" \
  -H "${USER_HDR}: ${USER_ID}")

echo "==> initialize as user ${USER_ID} (403 if not bound yet — OK for fresh install)"
CODE=$(curl -sS -o /tmp/kw-lark-init.json -w "%{http_code}" -D /tmp/kw-lark-headers.txt -X POST "$MCP_URL" "${HDR[@]}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"kingwork-verify","version":"0.1.0"}}}')
echo "init HTTP $CODE"
cat /tmp/kw-lark-init.json; echo

if [[ "$CODE" == "403" ]]; then
  echo "OK: gateway requires Lark bind (lark_not_bound). Open bindUrl from /oauth/status then re-run."
  exit 0
fi

if [[ "$CODE" != "200" ]]; then
  echo "WARN: unexpected init status $CODE"
fi

SID=$(awk -F': ' 'tolower($1)=="mcp-session-id"{print $2}' /tmp/kw-lark-headers.txt | tr -d '\r' | tail -n1 || true)
EXTRA=()
if [[ -n "${SID:-}" ]]; then
  EXTRA+=(-H "Mcp-Session-Id: ${SID}")
  echo "session: $SID"
fi

echo "==> tools/list"
curl -sS -X POST "$MCP_URL" "${HDR[@]}" "${EXTRA[@]}" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' | python3 -c '
import sys,json
raw=sys.stdin.read()
try:
  d=json.loads(raw)
except Exception:
  print(raw)
  sys.exit(2)
tools=(d.get("result") or {}).get("tools") or []
print("tool_count", len(tools))
for t in tools[:15]:
  print("-", t.get("name"))
if len(tools)>15:
  print("...")
if not tools:
  sys.exit(2)
'
echo
echo "OK: multi-user gateway + upstream responded with tools for user ${USER_ID}"
