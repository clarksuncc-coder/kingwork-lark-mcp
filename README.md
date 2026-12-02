# Kingwork · Lark（国际版）MCP 中台

企业级接入形态：自建 **Streamable HTTP MCP** + **Bearer 网关**，Kingwork 只登记 URL/Token。  
对标 Lingee「企业自建连接器 · Lark」，**不是**在浏览器里粘贴 `X-Lark-MCP-UAT` 的 Demo。

```text
Kingwork 连接器
  → http://<host>:3200/mcp  (Bearer MCP_AUTH_TOKEN)
    → lark-mcp streamable :3201
      → https://open.larksuite.com  (App + user_access_token)
```

本机默认 `<host>` 为 `127.0.0.1`；CVM 首期公网为 `http://124.221.158.110:3200/mcp`（明文 HTTP）。

## 能力说明

一次接好后，对话可用的工具 =

`MCP 暴露的工具 ∩ 开放平台已开通权限 ∩ Kingwork 白名单`

扩能力优先：**开权限 / 调 `LARK_TOOLS` / 开白名单**，不必改 Kingwork 客户端。

## 1. 开放平台（必做）

按清单操作：[docs/OPEN_PLATFORM_SETUP.md](docs/OPEN_PLATFORM_SETUP.md)

要点：

- 域名：**Lark 国际** `open.larksuite.com`（`LARK_DOMAIN` 不要改成 `open.feishu.cn`）
- Redirect：`http://localhost:3000/callback`（仅本机 `login.sh`）
- 发布应用版本
- `LARK_TOKEN_MODE=user_access_token`

## 2. 本机配置

```bash
cd /Users/kingdee/Documents/cursor/kingwork-lark-mcp
cp .env.example .env
# 编辑 .env：APP_ID、APP_SECRET、MCP_AUTH_TOKEN（须为强随机串，不能是 changeme）
npm install
chmod +x scripts/*.sh
```

## 3. 用户身份登录（个人文档 / 真实用户操作）

`./scripts/login.sh` **只在 Mac 本机**用浏览器授权（Lark 国际账号）。容器和 CVM 里不要跑它。

成功后本地保存用户令牌。部署到 CVM 时，把 `USER_ACCESS_TOKEN` 写入服务器 `.env`（不要提交 git）。

## 4. 启动中台

```bash
./scripts/start.sh
```

对外（Kingwork）：

| 项 | 本机 | CVM（首期） |
| --- | --- | --- |
| URL | `http://127.0.0.1:3200/mcp` | `http://124.221.158.110:3200/mcp` |
| Auth | `Authorization: Bearer <MCP_AUTH_TOKEN>` | 同左（与服务器 `.env` 一致） |
| Health | `GET http://127.0.0.1:3200/health` | `GET http://124.221.158.110:3200/health` |

校验：

```bash
./scripts/verify.sh
```

期望：无 Token → 401；有 Token → `tools/list` 非空。网关日志含 `[audit] tools/call ...`。

停止：在 `start.sh` 终端 Ctrl+C。

## 5. 登记到 Kingwork

1. 打开 http://127.0.0.1:5173 → **设置 → 连接器管理**
2. **添加 Lark 模板**（或自定义）
3. 填写：
   - 名称：`Lark`
   - 编码：`lark`
   - 服务器地址：本机用 `http://127.0.0.1:3200/mcp`；连 CVM 用 `http://124.221.158.110:3200/mcp`
   - Bearer Token：与中台 `.env` 的 `MCP_AUTH_TOKEN` 相同（不能是 `changeme`）
4. **测通并启用**
5. 写入类工具默认关闭；需要发消息等再开「允许写入」
6. **新任务** 验收：让助手读取一篇你有权限的 Lark 文档

工具名前缀：`mcp_lark_<toolName>`。

## 6. 密钥与运维

| 项 | 要求 |
| --- | --- |
| App Secret / UAT | 只在中台 `.env` / 密钥管理，**永不进 kingwork 前端仓库或 git** |
| MCP_AUTH_TOKEN | 强随机，不能是 `changeme`；仅 Kingwork 连接器与网关共享 |
| Token 过期 | 本机重新 `./scripts/login.sh`；CVM 把新的 `USER_ACCESS_TOKEN` 写入服务器 `.env` 后重启容器 |
| 审计 | 网关 stdout：`[audit] tools/call name=...`（可重定向到日志系统） |
| 生产 | 首期可用明文 HTTP `:3200`；之后再 HTTPS 反代到 3200；上游保持 loopback |

## Docker（CVM / 无头）

容器内**不会**跑浏览器 OAuth，也**不会**给上游传 `--oauth`。

1. 本机 `./scripts/login.sh` 取得用户令牌
2. 在**服务器** `.env` 填写 `APP_ID`、`APP_SECRET`、`USER_ACCESS_TOKEN`，以及非 `changeme` 的 `MCP_AUTH_TOKEN`；保持 `LARK_DOMAIN=https://open.larksuite.com`、`LARK_TOKEN_MODE=user_access_token`
3. 再启动：

```bash
docker compose up -d --build
```

缺少 `USER_ACCESS_TOKEN` 时容器会直接退出并提示，而不是卡住等回调。公网地址：`http://<host>:3200/mcp`。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| `login` 超时 | 检查 redirect URL；60s 内完成授权（仅 Mac） |
| `tools/list` 空 | 检查应用是否已发布、权限是否开通、`LARK_TOOLS` |
| 401 from gateway | Kingwork Bearer 是否等于 `MCP_AUTH_TOKEN`，且不是 `changeme` |
| 502 upstream | 看 `.run/upstream.log`；确认 3201 在听 |
| 容器立刻退出要 UAT | 在服务器 `.env` 写入 `USER_ACCESS_TOKEN` 后重启 |
| 调工具 403/权限错 | 开放平台权限或文档对用户不可见 |

## 与 kingwork-mcp 关系

| 服务 | 用途 |
| --- | --- |
| `kingwork-mcp` :3100 | 样板 ping/echo |
| `kingwork-lark-mcp` :3200 | 真实 Lark 国际业务工具 |

二者可在 Kingwork **同时启用**为两条连接器。
