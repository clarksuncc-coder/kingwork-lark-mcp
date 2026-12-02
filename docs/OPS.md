# 运维：密钥、刷新、审计

## 密钥分级

| 密钥 | 存放 | 谁使用 |
| --- | --- | --- |
| `APP_ID` / `APP_SECRET` | 仅 `kingwork-lark-mcp/.env` 或云密钥管理 | 上游 lark-mcp |
| `USER_ACCESS_TOKEN`（可选） | 同上；或由 `login` 本地存储 | 上游以用户身份调 Open API |
| `MCP_AUTH_TOKEN` | 中台 `.env` + Kingwork 连接器本地配置 | Kingwork → 网关 |

禁止：把 App Secret / UAT 写进 `kingwork` 前端仓库或提交 git。

## Token 刷新 / 重新授权

1. **本机开发（推荐）**  
   - 定期或失败时执行 `./scripts/login.sh`  
   - 开放平台开启 refresh user_access_token  
   - 上游在 `127.0.0.1` 时可带 `--oauth`（见 `start-upstream.sh`）

2. **无头 / 容器**  
   - CI/运维注入新的 `USER_ACCESS_TOKEN` 后 `docker compose up -d`  
   - 或改为应用身份 `LARK_TOKEN_MODE=tenant_access_token`（无法覆盖「用户私人文档」场景）

3. **Kingwork 侧表现**  
   - 工具调用返回授权/过期类错误时：提示用户联系管理员重新 `login`，不必改连接器 URL

## 审计

网关对每个 JSON-RPC 请求打日志：

```text
[audit] 2026-... tools/call name=docx.v1.document.rawContent id=3
```

生产建议：

- `./scripts/start.sh` 的 `.run/gateway.log` 接入集中日志
- 保留 `tools/call` 名称与时间；**不要**把完整 arguments 明文落盘（可能含文档内容）

当前实现只记录 method / tool name / id，不记录参数正文。

## 健康检查

```bash
curl -s http://127.0.0.1:3200/health
./scripts/verify.sh
```

## 生产暴露

- TLS 终止在 Nginx/Caddy；反代到 `127.0.0.1:3200`
- 上游 `3201` 仅监听 loopback
- 防火墙仅放行必要来源；`MCP_AUTH_TOKEN` 使用长随机串
