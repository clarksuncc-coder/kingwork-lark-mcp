# 同租户多员工（企业形态）

同一公司 Lark 企业应用（一份 `APP_ID` / `APP_SECRET`），**每个 Kingwork 登录用户各自 OAuth**，中台按用户隔离 `user_access_token`。

```text
Kingwork 用户 A
  Authorization: Bearer <MCP_AUTH_TOKEN>
  X-Kingwork-User-Id: <A 的 kingwork/erp user id>
    → 网关取 A 的 UAT → lark-mcp → 仅 A 可见的 Lark 数据

未绑定用户调用 /mcp → 403 { error: "lark_not_bound", bindUrl }
```

## 开放平台

1. 应用建在**公司企业租户**（不要用个人「用户xxxx的组织」当正式）
2. **安全设置 → 重定向 URL** 增加公网回调，例如：  
   `http://124.221.158.110:3200/oauth/callback`（有 HTTPS 后换成 https）
3. 开通 **用户身份** 权限（云文档 / 消息等），发布版本
4. 员工绑定后若 scope 仍少，补权限后再走一遍 `/oauth/start`

## 中台 API

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/health` | 无 | `mode: multi_user` |
| GET | `/oauth/start?user_id=` | Bearer | 302 到 Lark 授权页 |
| GET | `/oauth/callback` | 无（Lark 回调） | 写 token 库 |
| GET | `/oauth/status?user_id=` | Bearer | `{ bound, bindUrl, expiresAt }` |
| POST/DELETE | `/oauth/unbind?user_id=` | Bearer | 删除该用户 UAT |
| POST | `/mcp` | Bearer + `X-Kingwork-User-Id` | MCP；无用户头 400；未绑定 403 |

Kingwork 侧改造说明见仓库根目录 [KINGWORK_PROMPT.md](../KINGWORK_PROMPT.md)。

## 服务器 `.env` 要点

```env
APP_ID=...
APP_SECRET=...
MCP_AUTH_TOKEN=<长随机>
PUBLIC_BASE_URL=http://124.221.158.110:3200
OAUTH_REDIRECT_URI=http://124.221.158.110:3200/oauth/callback
LARK_DOMAIN=https://open.larksuite.com
LARK_TOKEN_MODE=user_access_token
```

**不要**再依赖全局 `USER_ACCESS_TOKEN` 作为正式方案。

## 部署

```bash
docker compose up -d --build
curl -s http://127.0.0.1:3200/health
```

Token 持久化在 Docker volume `lark-user-tokens`。
