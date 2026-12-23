# Sherlly 后台线上部署

这个项目的前端可以继续作为 Electron exe 使用；线上只需要部署 `server/index.cjs` 这个 Node/Express 后台。

## 推荐平台

- Render / Railway / Fly.io / 自己的云服务器都可以直接运行当前后台。
- Cloudflare Workers 已提供独立实现：`cloudflare/worker.js` 使用 Cloudflare KV 保存账号、登录会话和同步数据，并兼容 `/health`、`/ready`、`/api/auth/*`、`/api/data` 接口。

## 必填环境变量

```env
PORT=8787
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/sherlly?retryWrites=true&w=majority
MONGODB_DB=sherlly
MONGODB_COLLECTION=appData
MONGODB_USERS_COLLECTION=users
MONGODB_SESSIONS_COLLECTION=sessions
SHERLLY_SESSION_TTL_DAYS=30
SHERLLY_API_TOKEN=<一段足够长的随机字符串>
CORS_ORIGIN=*
```

`SHERLLY_API_TOKEN` 是后台访问门禁；前端会用 `X-Sherlly-Token` 发送它。账号登录成功后，用户会话 token 使用 `Authorization: Bearer <login-token>` 发送，数据归属于该登录账号。

如果需要更换或同步 token，参考 [Token 更换与重新部署流程](./token-rotation.md)。

## Render 部署

仓库里已经提供 `render.yaml`。

1. 在 Render 新建 Blueprint 或 Web Service。
2. Build Command 使用 `npm ci --omit=dev`。
3. Start Command 使用 `npm run start`。
4. Health Check Path 使用 `/health`。
5. 在 Render 环境变量里配置 `MONGODB_URI` 和 `SHERLLY_API_TOKEN`。
6. 部署成功后访问 `https://你的服务域名/health`，看到 `{ "ok": true }` 即后台可访问。
7. 访问 `https://你的服务域名/ready`，确认 MongoDB 连通。
8. 前端第一次连接线上后台时，在应用内注册账号；之后换电脑登录同一账号即可同步同一份数据。

## Docker 部署

```bash
docker build -t sherlly-server .
docker run -p 8787:8787 --env-file .env sherlly-server
```

## Cloudflare Workers 部署

Cloudflare 版本不使用 MongoDB；它通过 KV 命名空间 `SHERLLY_DATA` 保存应用数据，并用 Durable Object `SHERLLY_AUTH_STORE` 保存账号、密码和会话这类强一致 auth 状态。

1. 安装依赖：

```bash
npm install
```

2. 登录 Cloudflare：

```bash
npx wrangler login
```

3. 创建生产 KV 命名空间：

```bash
npm run cf:kv:create
```

把命令输出里的 `id` 填到 `wrangler.jsonc` 的 `kv_namespaces[0].id`。

4. 创建预览 KV 命名空间：

```bash
npx wrangler kv namespace create SHERLLY_DATA --preview
```

把命令输出里的 `preview_id` 填到 `wrangler.jsonc` 的 `kv_namespaces[0].preview_id`。

5. 账号与会话的 Durable Object 绑定和 migration 已写入 `wrangler.jsonc`，直接部署即可。

6. 写入后台访问 token：

```bash
npm run cf:secret:token
```

7. 部署 Worker：

```bash
npm run cf:deploy
```

8. 部署成功后检查：

```bash
curl https://你的-worker域名/health
curl https://你的-worker域名/ready
curl -X POST -H "Content-Type: application/json" -H "X-Sherlly-Token: <后台token>" \
  -d "{\"username\":\"demo@example.com\",\"password\":\"secret123\"}" \
  "https://你的-worker域名/api/auth/register"
```

### 企业微信自建应用回调

企业微信回调只接收成员发给自建应用的文本消息，不读取员工会话存档或群聊。回调地址为：

```text
https://你的-worker域名/api/integrations/wecom/callback
```

在企业微信应用的“接收消息”设置中填写该 URL、Token 和 EncodingAESKey。Worker 侧需写入以下 Secret：

```bash
npx wrangler secret put WECOM_TOKEN
npx wrangler secret put WECOM_ENCODING_AES_KEY
npx wrangler secret put WECOM_CORP_ID
npx wrangler secret put WECOM_USER_MAP_JSON
```

`WECOM_USER_MAP_JSON` 是企业微信成员 `UserID` 到 Sherlly 登录用户内部 ID 的 JSON 映射，例如 `{"wecom-user-id":"sherlly-user-id"}`。只映射明确获准的成员；未映射成员的消息会被忽略。用户在 Sherlly 的“外部连接 → 企业微信自建应用 → 管理员配置参考”可查看自己的内部用户 ID 和回调地址，不要填登录昵称。

在 `wrangler.jsonc` 的 `vars.WECOM_AGENT_ID` 填写自建应用的 AgentID（必填）；它是应用编号，不是 CorpID。Token 与 EncodingAESKey 必须与企业微信后台一致，密钥仅通过 Secret 配置。部署 Worker 后，在企业微信后台完成 URL 验证。GET 验证不要求成员映射或用户启用接收。

随后登录 Sherlly，在“外部连接 → 企业微信自建应用”检查“配置完成、当前账号已映射”，再点击“我已确认范围，启用接收”。接收默认关闭，可随时点“暂停接收”；映射调整、用户撤销接收都会影响后续消息，其他账号不受影响。此设置保存在服务端，不随普通数据导入覆盖。

向应用发送例如“王总：明天下午跟进合同”。系统按既有任务关键词逐行筛选，收到时用规则提取负责人和截止时间，相对日期固定按 `Asia/Shanghai` 解析。打开应用时每 30 秒同步候选；也可手动“刷新状态和候选”。候选展示来源和解析结果，用户确认后才创建正式任务；不调用 LLM，不自动发送回复。图片、语音等非文本消息不生成候选。

含密码、口令、token、secret、API key 等模式的行不进入普通候选，只保留不含原文的安全速记提示。成员 ID、来源消息 ID 用于溯源。Worker 不记录消息正文或密钥。

消息回执在用户 Durable Object 中保存 7 天，防止重试或用户确认后重复生成候选。接收时间戳允许前后 10 分钟；回调体限制 64 KiB，文本限制 16,000 字节，候选按既有规则最多 20 条。候选写入与回执在同一事务提交，普通同步沿用 revision 冲突处理。

本地验证（建议 Node.js 22.13+，SQLite 测试使用内置 `node:sqlite`）：

```bash
node node_modules/vitest/vitest.mjs run tests/wecomIntegration.test.js tests/workerRouting.test.js tests/clipboardCapture.test.js
```

代码与本地测试不代表已完成真实企业微信联调。上线后还需实测 URL 验证、文本进入正确账号、未映射成员忽略、暂停后不再新增及重复回调不重复入库。

## exe 连接线上后台

构建 exe 前，把前端环境变量指到线上后台：

```env
VITE_SHERLLY_API_URL=https://你的服务域名
VITE_SHERLLY_API_TOKEN=<和后台一致的 token>
```

开发时也可以先在本机 `.env` 里这样配置，然后启动桌面端验证。

## exe 加载线上页面

如果希望“页面改了不用重新发 exe”，就把桌面端做成稳定外壳：

1. 把前端 `dist` 部署到 Cloudflare Pages / Vercel / Netlify / GitHub Pages 等静态托管平台。
2. 在这个前端部署环境里配置：

```env
VITE_SHERLLY_API_URL=https://你的后台服务域名
VITE_SHERLLY_API_TOKEN=<和后台一致的 token>
```

3. 打包 exe 前配置：

```env
SHERLLY_RENDERER_URL=https://你的前端页面域名
```

4. 执行：

```bash
npm run renderer:config
npm run pack:win
```

生成的 exe 会优先加载 `SHERLLY_RENDERER_URL`。之后只要前端页面仍部署在同一个 URL，修改页面后只需要重新部署 Web 前端，不需要重新发布 exe。远程页面不可访问时，exe 会回退到安装包内置的 `dist/index.html`。

内置 `dist` 只是兜底页面；`vite.config.js` 使用 `base: "./"`，这样兜底页面通过 Electron 的 `file://` 方式加载时，JS/CSS 资源仍会走相对路径，不会因为 `/assets/...` 指向磁盘根目录而白屏。

仓库已提供 `.github/workflows/deploy-frontend.yml`，默认把前端部署到 GitHub Pages。当前仓库的默认前端地址是：

```text
https://sherllyzhao.github.io/assistant/
```

## GitHub Releases 自动发布安装包

仓库已提供 `.github/workflows/release-desktop.yml`。它会监听 `main` / `master` 分支上的 `package.json` 改动；只有 `version` 字段发生变化时，才会按这个版本自动发布安装包。

第一次使用前，在 GitHub 仓库配置：

- Repository variable `SHERLLY_RENDERER_URL`：线上前端页面地址。
- Repository variable `VITE_SHERLLY_API_URL`：线上后台 API 地址，用作安装包内置页面的回退配置。
- Repository secret `VITE_SHERLLY_API_TOKEN`：和后台 `SHERLLY_API_TOKEN` 一致。

`SHERLLY_RENDERER_URL` 是桌面端远程页面地址。如果这个变量没配，GitHub Actions 会自动使用当前仓库的 GitHub Pages 地址：`https://sherllyzhao.github.io/assistant/`。如果你以后换到 Cloudflare Pages / Vercel / 自定义域名，再把 `SHERLLY_RENDERER_URL` 改成新地址即可。

`VITE_SHERLLY_API_URL` 和 `VITE_SHERLLY_API_TOKEN` 决定前端是否启用云同步。GitHub Actions 会在前端部署和安装包构建前检查这两个值；缺少时会直接失败，避免发出只能使用空本地数据的页面或安装包。

发布步骤示例：

```bash
npm version patch --no-git-tag-version
git add package.json
git commit -m "chore: release 0.1.1"
git push
```

GitHub Actions 会读取 `package.json` 里的版本号，先在 runner 里临时同步 `package-lock.json`，再自动创建或复用 `v版本号` tag，安装依赖、写入桌面端远程页面配置、运行目标检查、构建前端和 Windows 安装包，然后上传到对应 GitHub Release。如果版本号没变且对应 tag 已存在，发布会被跳过；如果上一次发包失败导致 tag 不存在，推送 lockfile 或 workflow 修复后会补发当前版本。

## 桌面端自动更新

桌面端使用 `electron-updater` 读取 GitHub Release 中的 `latest.yml`。应用启动后会自动检查新版本；如果发现 `package.json` 版本号更高的 Release，页面顶部会提示用户。用户点击“下载并安装”后，应用会下载更新包，下载完成后自动重启并安装。

安装包的更新源在 `package.json` 里固定为 GitHub 仓库 `sherllyzhao/--`，避免 `electron-builder` 根据 CI 环境或仓库名猜错到其他仓库。

自动更新需要满足：

- GitHub Release 中包含 Windows 安装包、`latest.yml` 和 `.blockmap` 文件。
- `package.json` 的 `version` 必须比用户当前安装版本更高。
- 安装包能访问 GitHub Release 资产。私有仓库的 Release 默认不适合直接给普通用户自动更新；普通用户没有 GitHub 权限时会看到 404。要么把 Release 放在公开仓库，要么改用独立更新服务器。

## API 检查

```bash
curl https://你的服务域名/health
curl https://你的服务域名/ready
curl -X POST -H "Content-Type: application/json" -H "X-Sherlly-Token: <后台token>" \
  -d "{\"username\":\"demo@example.com\",\"password\":\"secret123\"}" \
  "https://你的服务域名/api/auth/login"
```
