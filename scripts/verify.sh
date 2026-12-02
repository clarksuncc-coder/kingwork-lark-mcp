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

HDR=(-H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer ${MCP_AUTH_TOKEN}")

echo "==> initialize"
curl -sS -D /tmp/kw-lark-headers.txt -X POST "$MCP_URL" "${HDR[@]}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"kingwork-verify","version":"0.1.0"}}}'
echo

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
d=json.load(sys.stdin)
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
echo "OK: gateway + upstream responded with tools"
