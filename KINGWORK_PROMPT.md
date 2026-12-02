# Kingwork 改造提示词（复制到 kingwork 工程对话里用）

把下面整段提示词复制到 **kingwork** 仓库的 Agent 对话中执行。中台 `kingwork-lark-mcp` 已改为同租户多员工；Kingwork 只需对接协议，**不要**把 Lark App Secret / UAT 写进前端仓库。

---

## 提示词开始

你在 **kingwork** 前端工程里改 MCP / Lark 连接器，对接已升级的 `kingwork-lark-mcp` 多用户中台。

### 背景（只读，勿改中台）

中台地址示例：`http://124.221.158.110:3200`（或本机 `http://127.0.0.1:3200`）。

协议：

1. 连接器仍用共享 `MCP_AUTH_TOKEN`（Bearer），**不是** Lark UAT。
2. **每次**调用 MCP（含 initialize / tools/list / tools/call）必须带请求头：  
   `X-Kingwork-User-Id: <当前登录 Kingwork/ERP 用户的稳定 id>`  
   建议用 `ErpSession.identity.id`（number 转 string）。缺头 → 中台 400。
3. 该用户未绑定 Lark → MCP 返回 **HTTP 403** JSON：  
   `{ "error": "lark_not_bound", "userId", "bindUrl" }`  
   前端应引导用户打开 `bindUrl` 完成授权（新窗口），然后轮询状态。
4. 绑定 API（均需 `Authorization: Bearer <MCP_AUTH_TOKEN>`）：  
   - `GET {base}/oauth/status?user_id=<id>` → `{ bound, expired, bindUrl, expiresAt, scopes }`  
   - `GET {base}/oauth/start?user_id=<id>` → **302** 到 Lark（用 `window.open` 打开完整 URL；不要用 fetch 跟重定向当 API）  
   - `POST {base}/oauth/unbind?user_id=<id>` → 解绑  
5. `GET {base}/health` → `{ mode: "multi_user", ... }`

现有参考文件（按实际路径调整）：

- `src/lib/mcpConnection.ts` — `McpConnector`、localStorage `kingwork.mcpConnectors`（目前全浏览器共用）
- `src/lib/mcpClient.ts` / `vite-mcp-proxy.ts` — 转发 url + authToken + headers
- `src/pages/McpSettingsPanel.tsx` — 连接器管理 UI
- `src/lib/erpConnection.ts` — `ErpSession.identity.id`（已有按用户会话）

### 目标行为

1. **同一公司租户**：所有人共用一条 Lark 连接器配置（URL + MCP Bearer）。
2. **不同员工不同 Lark 视野**：工具调用必须带当前登录用户的 `X-Kingwork-User-Id`。
3. UI：在连接器管理或用户菜单增加 **「绑定 / 重新绑定 / 解绑我的 Lark」**，展示绑定状态（已绑定 / 未绑定 / 已过期）。
4. 聊天里若工具因未绑定失败，提示去绑定，不要静默失败。
5. **禁止**把 `APP_SECRET`、Lark `USER_ACCESS_TOKEN` 存进 localStorage 或提交 git。

### 请你实现的改动

#### A. MCP 请求统一注入用户头

- 在组装 `McpEndpoint` / proxy 请求处：若存在 `loadErpSession()`，自动附加 header：  
  `{ key: 'X-Kingwork-User-Id', value: String(session.identity.id) }`  
- 保证测通、tools/list、聊天 tools/call 都走同一逻辑。
- 未登录 ERP 时：禁用 Lark 连接器调用，并提示先登录。

#### B. Lark 绑定状态 API 封装

新建例如 `src/lib/larkBinding.ts`：

- `getLarkMidtierBase(connector): string` — 从连接器 URL 去掉 `/mcp` 得到 origin+port  
- `fetchLarkBindStatus(base, mcpToken, userId)`  
- `openLarkBindPopup(base, mcpToken, userId)` — 打开  
  `${base}/oauth/start?user_id=${encodeURIComponent(userId)}`  
  注意：浏览器打开带 Bearer 的 302 页较麻烦；推荐两种之一：  
  1. **（推荐）** 中台 `/oauth/start` 已要求 Bearer：用 `fetch` 拿不到 Location 时，可改为 Kingwork 先 `GET /oauth/status` 展示 bindUrl，但 start 需要 Bearer。请实现：用 `fetch(startUrl, { headers: { Authorization }, redirect: 'manual' })` 读取 `Location` 再 `window.open(location)`；若 CORS 挡了，则在 vite 代理增加 `/lark-oauth-proxy` 转发到中台 `/oauth/*`。  
  2. 或给连接器 settings 增加「打开绑定页」按钮，通过现有 `vite-mcp-proxy` 同类代理访问 oauth。  
- `unbindLark(base, mcpToken, userId)`  
- 绑定弹窗关闭后 `fetchLarkBindStatus` 刷新。

#### C. UI

- `McpSettingsPanel`：对 `code === 'lark'`（或名称含 Lark）的连接器展示：  
  - 当前用户 id  
  - 绑定状态  
  - 按钮：绑定 Lark / 重新绑定 / 解绑  
- `createLarkConnectorTemplate()`：默认 URL 改为可配置的中台地址（如 `http://124.221.158.110:3200/mcp`），headers 预留 Authorization；**不要**写死用户 UAT。
- 可选：用户菜单显示「Lark：已绑定/未绑定」。

#### D. 错误处理

- Proxy/chat 若收到 HTTP 403 且 body.error === `lark_not_bound`：弹出「请先绑定 Lark」并提供打开绑定的入口。
- HTTP 400 `kingwork_user_required`：提示未登录或不支持的会话。

#### E. 不要做的事

- 不要实现「每人一个 MCP_AUTH_TOKEN」。
- 不要把 UAT 存进 `McpConnector`。
- 不要改 ERP 登录协议本身；只复用 `ErpSession`。
- 不要在未登录用户间共享绑定状态假象（状态必须按 `identity.id` 问中台）。

### 验收

1. 用户 A 登录 → 绑定 Lark → tools/list 成功 → 能读 A 有权限的文档。  
2. 用户 B 登录（同浏览器换账号）→ 未绑定时 403 → 绑定 B 的 Lark → 只能打到 B 的数据。  
3. A/B 的连接器 URL 与 Bearer 相同，仅 `X-Kingwork-User-Id` 与中台 token 库不同。  
4. 解绑后再次调用回到 403。

### 实现约束

- 保持现有 TypeScript / React 风格；改动集中、可审。  
- 若需 vite 代理 oauth，写清路径与用途。  
- 完成后用简短说明列出改了哪些文件。

## 提示词结束
