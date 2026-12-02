# Lark 国际开放平台配置清单（人工一次）

面向 **Lark 国际版**（`https://open.larksuite.com`），不是飞书中国 `open.feishu.cn`。

完成本清单后，再回到仓库根目录按 [README.md](../README.md) 启动 MCP 中台。

## 1. 创建应用

1. 打开 [Lark Open Platform / Developer Console](https://open.larksuite.com/app)
2. 使用你的 **Lark 国际** 账号登录（需有权创建企业自建应用）
3. **Create enterprise app**（企业自建应用）
4. 填写名称（例：`Kingwork Lark MCP`）、描述、图标 → Create
5. 进入应用 → **Credentials & Basic Info**，保存：
   - **App ID**（形如 `cli_xxx`）
   - **App Secret**
6. 将两者写入本机 `kingwork-lark-mcp/.env`（见 `.env.example`），**勿提交 git**

## 2. 开通权限（第一期：文档 + 消息 + 通讯录 + Base 只读向）

在应用 **Permissions** 中批量申请（名称以控制台实际为准；用户身份与应用身份按需都勾）：

**文档 / Wiki / Drive**

- View and edit new Docs（或 View upgraded Docs / Create upgraded Docs，按你是否写入）
- Search docs
- View wiki / wiki readonly
- Download media in docs（若要读附件）

**消息 / 群**

- Read messages / Send messages（发送默认在 Kingwork 白名单关闭）
- Obtain group information / Create group（建群默认关）

**通讯录**

- Obtain user ID via email or mobile
- Get basic contact info / user base readonly

**多维表格 Base（可选）**

- View / manage Base（写入类在 Kingwork 默认关）

> 原则：开放平台权限可以开全一点；**真正能不能写**由 Kingwork 连接器「允许写入 + 工具白名单」二次收敛。

## 3. 安全设置：OAuth 回调

1. 应用 → **Security Settings** → **Redirect URLs**
2. **多员工企业形态（正式）** 添加中台回调，与 `.env` 的 `OAUTH_REDIRECT_URI` 一致，例如：  
   `http://124.221.158.110:3200/oauth/callback`（上 HTTPS 后改为 https）
3. （可选）本机旧版 `login.sh` 仍可用：`http://localhost:3000/callback`
4. 若有 **Refresh user_access_token** 开关，请打开
5. 正式应用请建在**公司企业租户**，不要用个人「用户xxxx的组织」当生产

## 4. 应用能力（按需）

若要发消息给用户：在 **Add app capabilities** 中启用 **Bot**，并按文档配置。

## 5. 发布版本

1. **Version Management & Release** → Create version
2. 填写版本号与更新说明 → Save → Submit
3. 等待管理员审核通过（你自己的测试企业通常可自行通过）

未发布时，多数 OpenAPI 在生产数据上会失败。

## 6. 验收（开放平台侧）

- [ ] App ID / Secret 已写入 `.env`
- [ ] Redirect `http://localhost:3000/callback` 已添加
- [ ] 文档/消息相关权限已申请并通过
- [ ] 应用版本已发布
- [ ] 本机可执行：`./scripts/login.sh` 并在浏览器用 Lark 国际账号授权成功

完成后执行：

```bash
cd /Users/kingdee/Documents/cursor/kingwork-lark-mcp
cp .env.example .env   # 填入 APP_ID / APP_SECRET / MCP_AUTH_TOKEN
./scripts/login.sh     # 用户身份授权
./scripts/start.sh     # 启动上游 MCP + Bearer 网关
./scripts/verify.sh    # initialize + tools/list
```
