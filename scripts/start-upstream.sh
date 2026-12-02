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

is_docker_or_headless() {
  [[ "${LARK_HEADLESS:-}" == "1" ]] || [[ -f /.dockerenv ]]
}

# Docker/headless: never pass --oauth (no browser, no localhost:3000/callback, no keytar).
# CVM user-token deploy must inject USER_ACCESS_TOKEN. Local Mac may use login.sh + --oauth.
if is_docker_or_headless; then
  if [[ -z "${USER_ACCESS_TOKEN:-}" ]]; then
    echo "Docker/headless: USER_ACCESS_TOKEN is required."
    echo "Run ./scripts/login.sh on a Mac, then put the user token in the server .env."
    echo "Containers do not run browser OAuth."
    exit 1
  fi
  ARGS+=(-u "$USER_ACCESS_TOKEN")
elif [[ -n "${USER_ACCESS_TOKEN:-}" ]]; then
  ARGS+=(-u "$USER_ACCESS_TOKEN")
else
  # Local streamable + oauth helps refresh on localhost binds
  if [[ "$UPSTREAM_HOST" == "127.0.0.1" || "$UPSTREAM_HOST" == "localhost" ]]; then
    ARGS+=(--oauth)
  fi
fi

echo "==> Starting lark-mcp streamable on ${UPSTREAM_HOST}:${UPSTREAM_PORT}"
echo "    domain=${LARK_DOMAIN} tools=${LARK_TOOLS} tokenMode=${LARK_TOKEN_MODE}"
exec npx "${ARGS[@]}"
