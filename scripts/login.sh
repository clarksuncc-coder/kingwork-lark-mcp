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

: "${APP_ID:?Set APP_ID in .env}"
: "${APP_SECRET:?Set APP_SECRET in .env}"
LARK_DOMAIN="${LARK_DOMAIN:-https://open.larksuite.com}"

echo "==> OAuth login against ${LARK_DOMAIN}"
echo "    Ensure redirect URL http://localhost:3000/callback is configured on the app."
echo "    Complete browser authorization within 60s."
echo

# Default: grant all permissions already approved on the app (recommended).
# To force refresh support, ensure the app enables refresh user_access_token.
npx -y @larksuiteoapi/lark-mcp login \
  -a "$APP_ID" \
  -s "$APP_SECRET" \
  -d "$LARK_DOMAIN"

echo
echo "==> Login finished. Tokens are stored by lark-mcp locally."
echo "    Next: ./scripts/start.sh"
