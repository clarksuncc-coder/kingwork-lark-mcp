#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Prefer an existing .env (local dev, or a compose bind-mount). If the file is
# absent, continue when required secrets are already in the environment
# (compose env_file / -e). Never require secrets to be baked into the image.
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [[ -z "${APP_ID:-}" || -z "${APP_SECRET:-}" || -z "${MCP_AUTH_TOKEN:-}" ]]; then
  echo "Missing APP_ID / APP_SECRET / MCP_AUTH_TOKEN."
  echo "Copy .env.example to .env and fill them, or inject the same variables into the environment."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "==> npm install"
  npm install
fi

mkdir -p "$ROOT/.run"
UP_LOG="$ROOT/.run/upstream.log"
GW_LOG="$ROOT/.run/gateway.log"

cleanup() {
  if [[ -n "${UP_PID:-}" ]] && kill -0 "$UP_PID" 2>/dev/null; then
    kill "$UP_PID" 2>/dev/null || true
  fi
  if [[ -n "${GW_PID:-}" ]] && kill -0 "$GW_PID" 2>/dev/null; then
    kill "$GW_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "==> Upstream lark-mcp → $UP_LOG"
bash "$ROOT/scripts/start-upstream.sh" >"$UP_LOG" 2>&1 &
UP_PID=$!

echo "==> Waiting for upstream..."
for i in {1..40}; do
  if curl -sf "http://${UPSTREAM_HOST:-127.0.0.1}:${UPSTREAM_PORT:-3201}/mcp" >/dev/null 2>&1 \
    || curl -sf "http://${UPSTREAM_HOST:-127.0.0.1}:${UPSTREAM_PORT:-3201}/health" >/dev/null 2>&1; then
    break
  fi
  # streamable may not expose /health; treat process alive + port open as ready
  if ! kill -0 "$UP_PID" 2>/dev/null; then
    echo "Upstream exited early. Tail of log:"
    tail -n 40 "$UP_LOG" || true
    exit 1
  fi
  if nc -z "${UPSTREAM_HOST:-127.0.0.1}" "${UPSTREAM_PORT:-3201}" 2>/dev/null; then
    break
  fi
  sleep 0.5
done

echo "==> Gateway → $GW_LOG"
node "$ROOT/gateway/server.mjs" >"$GW_LOG" 2>&1 &
GW_PID=$!
sleep 0.5

if ! kill -0 "$GW_PID" 2>/dev/null; then
  echo "Gateway failed. Log:"
  cat "$GW_LOG" || true
  exit 1
fi

echo
echo "Ready (multi-user):"
echo "  MCP:     http://127.0.0.1:${GATEWAY_PORT:-3200}/mcp"
echo "  Bearer:  MCP_AUTH_TOKEN"
echo "  Header:  X-Kingwork-User-Id: <kingwork user id>"
echo "  Bind:    GET /oauth/start?user_id=<id>  (with Bearer)"
echo "  Status:  GET /oauth/status?user_id=<id>"
echo "  Health:  http://127.0.0.1:${GATEWAY_PORT:-3200}/health"
echo
echo "Verify: ./scripts/verify.sh"
echo "Logs:   tail -f .run/upstream.log .run/gateway.log"
echo "Ctrl+C to stop."

wait
