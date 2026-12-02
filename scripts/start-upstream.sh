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

: "${APP_ID:?Set APP_ID in .env or the environment}"
: "${APP_SECRET:?Set APP_SECRET in .env or the environment}"

LARK_DOMAIN="${LARK_DOMAIN:-https://open.larksuite.com}"
LARK_TOOLS="${LARK_TOOLS:-preset.default}"
# Enterprise multi-user: always user token; UAT comes per-request from the gateway.
LARK_TOKEN_MODE="${LARK_TOKEN_MODE:-user_access_token}"
UPSTREAM_HOST="${UPSTREAM_HOST:-127.0.0.1}"
UPSTREAM_PORT="${UPSTREAM_PORT:-3201}"

ARGS=(
  -y @larksuiteoapi/lark-mcp mcp
  -a "$APP_ID"
  -s "$APP_SECRET"
  -d "$LARK_DOMAIN"
  -t "$LARK_TOOLS"
  --token-mode "$LARK_TOKEN_MODE"
  -m streamable
  --host "$UPSTREAM_HOST"
  -p "$UPSTREAM_PORT"
  -l en
)

# Multi-user: do NOT pass -u / --oauth here.
# Gateway injects each employee's UAT as Authorization Bearer on every /mcp POST.
# Optional legacy single-user: set LARK_LEGACY_SINGLE_UAT=1 and USER_ACCESS_TOKEN.
if [[ "${LARK_LEGACY_SINGLE_UAT:-}" == "1" && -n "${USER_ACCESS_TOKEN:-}" ]]; then
  echo "==> Legacy single-UAT mode (-u); multi-user headers will still override via Bearer"
  ARGS+=(-u "$USER_ACCESS_TOKEN")
fi

echo "==> Starting lark-mcp streamable on ${UPSTREAM_HOST}:${UPSTREAM_PORT}"
echo "    domain=${LARK_DOMAIN} tools=${LARK_TOOLS} tokenMode=${LARK_TOKEN_MODE} (per-request UAT via gateway)"
exec npx "${ARGS[@]}"
