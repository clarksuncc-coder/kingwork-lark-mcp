FROM node:22-bookworm-slim

WORKDIR /app

# curl: compose healthcheck and start.sh upstream wait loop
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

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
CMD ["bash", "scripts/start.sh"]
