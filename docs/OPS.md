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
