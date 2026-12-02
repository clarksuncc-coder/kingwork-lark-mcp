FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json* ./
# Tencent npm mirror is for image builds on the CVM only (not a repo-level .npmrc).
RUN npm config set registry https://mirrors.cloud.tencent.com/npm/ \
    && npm install --omit=dev

COPY gateway ./gateway
COPY scripts ./scripts
COPY .env.example ./
RUN chmod +x scripts/*.sh

ENV GATEWAY_HOST=0.0.0.0 \
    GATEWAY_PORT=3200 \
    UPSTREAM_HOST=127.0.0.1 \
    UPSTREAM_PORT=3201 \
    LARK_HEADLESS=1 \
    LARK_DOMAIN=https://open.larksuite.com

EXPOSE 3200

# APP_ID / APP_SECRET / MCP_AUTH_TOKEN / PUBLIC_BASE_URL come from compose/env at runtime.
# Per-employee UATs live in TOKEN_STORE_PATH volume — not a single USER_ACCESS_TOKEN.
# start.sh runs scripts/patch-lark-mcp-auth.mjs, then the installed lark-mcp CLI.
# Healthcheck uses Node fetch (see compose): slim base apt has no CA certs yet, so
# installing curl via apt on the CVM is unreliable (HTTPS mirrors fail; official apt is slow).
CMD ["bash", "scripts/start.sh"]
