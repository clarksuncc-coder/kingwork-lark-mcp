# 运维：密钥、刷新、审计（多员工）

## 密钥分级

| 密钥 | 存放 | 谁使用 |
| --- | --- | --- |
| `APP_ID` / `APP_SECRET` | 仅中台 `.env` | OAuth + 上游 lark-mcp |
| 每用户 UAT / refresh | `.data/user-tokens.json` 或 Docker volume | 网关按 `X-Kingwork-User-Id` 注入 |
| `MCP_AUTH_TOKEN` | 中台 `.env` + Kingwork 连接器 | Kingwork → 网关 |

禁止：把 App Secret / UAT 写进 kingwork 前端仓库或提交 git。

## Token 刷新 / 重新授权

1. 网关在代理 `/mcp` 前若 UAT 临近过期，会尝试 `refresh_token`
2. 刷新失败 → 403 `lark_not_bound`，员工重新打开 `/oauth/start`
3. 管理员可 `POST /oauth/unbind?user_id=` 强制解绑

## 审计

```text
[audit] 2026-... user=<kingworkUserId> tools/call name=docx... id=3
```

只记 method / tool name / userId / id，不记参数正文。

## 上游启动（Docker / compose）

`docker compose up -d --build` 仍然执行镜像里的 `bash scripts/start.sh`：网关 `:3200`，上游 lark-mcp streamable 只监听 `127.0.0.1:3201`。

上游不要打开 oauth，也不要传 `-u` 或进程级 `USER_ACCESS_TOKEN`。每个员工的 UAT 由网关按请求放进 `Authorization: Bearer`。`@larksuiteoapi/lark-mcp@0.5.1` 在未传 `-u` 时仍会挂上 `LarkAuthHandler`，`tools/call` 只承认 keytar 里的 token，会在请求开放平台之前返回 invalid/expired。`scripts/start-upstream.sh` 启动前给已安装的 0.5.1 打补丁：只有 oauth 打开时才挂该处理器，并直接运行 `node_modules` 里的 CLI（不用 `npx -y`，避免下载到未打补丁的副本）。不需要在镜像里安装 libsecret。

## 健康检查

```bash
curl -s http://127.0.0.1:3200/health
./scripts/verify.sh
```

## 生产暴露

- TLS 终止在 Nginx/Caddy；反代到 `127.0.0.1:3200`
- 开放平台 Redirect 与 `OAUTH_REDIRECT_URI` 一致（HTTPS）
- 上游 `3201` 仅 loopback
- 防火墙限制来源；`MCP_AUTH_TOKEN` 用长随机串
