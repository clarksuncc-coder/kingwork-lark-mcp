# Kingwork · Lark（国际版）MCP 中台（同租户多员工）

企业形态：自建 **Streamable HTTP MCP** + **Bearer 网关** + **按 Kingwork 用户隔离的 Lark OAuth**。  
同一公司一份 App；不同员工绑定不同 `user_access_token`，互不串号。

```text
Kingwork（每用户带 X-Kingwork-User-Id）
  → http://<host>:3200/mcp  (Bearer MCP_AUTH_TOKEN)
    → 网关取该用户 UAT
      → lark-mcp streamable :3201
        → https://open.larksuite.com
```

详细约定：[docs/MULTI_USER.md](docs/MULTI_USER.md)  
Kingwork 前端改造提示词：[KINGWORK_PROMPT.md](KINGWORK_PROMPT.md)

## 1. 开放平台

1. 在**公司企业租户**创建企业自建应用（见 [docs/OPEN_PLATFORM_SETUP.md](docs/OPEN_PLATFORM_SETUP.md)）
2. 开通 **用户身份** 权限（文档 / 消息等），发布版本
3. Redirect 增加：`http://<公网>:3200/oauth/callback`（及本机调试用的同路径）
4. `LARK_DOMAIN=https://open.larksuite.com`

## 2. 配置与启动

```bash
cp .env.example .env
# 填 APP_ID / APP_SECRET / MCP_AUTH_TOKEN / PUBLIC_BASE_URL / OAUTH_REDIRECT_URI
npm install
./scripts/start.sh
# 或 CVM：
docker compose up -d --build
```

| 项 | 值 |
| --- | --- |
| MCP URL | `http://<host>:3200/mcp` |
| Auth | `Authorization: Bearer <MCP_AUTH_TOKEN>` |
| 用户 | `X-Kingwork-User-Id: <kingworkUserId>` |
| 绑定 | `GET /oauth/start?user_id=<id>`（需 Bearer） |
| Health | `GET /health` |

```bash
./scripts/verify.sh
```

未绑定用户：`/mcp` 返回 **403** `lark_not_bound`（含 `bindUrl`）。

## 3. 密钥

| 密钥 | 存放 |
| --- | --- |
| App ID / Secret | 仅中台 `.env` |
| MCP_AUTH_TOKEN | 中台 `.env` + Kingwork 连接器配置 |
| 每用户 UAT | 中台 `.data/user-tokens.json`（Docker volume），**不进 Kingwork 前端** |

## 4. 与旧 Demo 的差异

- ~~全局一个 `USER_ACCESS_TOKEN`~~ → 员工各自 OAuth
- ~~本机 `login.sh` 作为正式路径~~ → 仅可选调试；正式走 `/oauth/start`
- Kingwork 必须传 `X-Kingwork-User-Id`
