# 桌面双便签

## 使用方式

Electron 启动时同时显示两个独立便签，完整主窗口在后台承载数据和提醒。

| 窗口 | 外观 | 日常操作 |
| --- | --- | --- |
| 任务便签 | 暖黄色顶栏、深色正文 | 快速新增、搜索、标记完成；点击任务打开主窗口详情 |
| 安全速记便签 | 淡蓝色顶栏、深色正文 | 搜索名称/标签、用主密码单独解锁、查看与复制 |
| 完整主窗口 | 保留原界面 | 编辑完整任务、安全速记，以及 AI、记忆、日报、笔记本等功能 |

- 拖动便签顶栏移动窗口，拖动窗口边缘调整大小；最小尺寸为 300×320（屏幕工作区更小时按工作区限制）。
- 图钉控制各自的置顶状态，默认置顶；位置、大小和置顶状态分别保存。
- 顶栏箭头打开对应的完整界面。主窗口顶部也可重新打开两个便签。
- 便签关闭按钮只隐藏；托盘菜单可以单独恢复便签或同时显示两个便签。
- 主窗口关闭按钮同样隐藏窗口，不停止任务提醒；彻底退出请使用托盘“退出”。
- 云端模式未登录时，便签只显示登录提示，需打开主窗口完成登录。
- 安全速记的创建、编辑、删除仍在完整主窗口进行，便签不复制复杂编辑表单。

## 数据与安全边界

1. **单一数据所有者**：只有完整主窗口挂载 `App` 和 `createDataSession`。便签不独立读取/保存整份业务数据，不启动云同步、剪贴板监听或任务提醒。
2. **操作而非旧快照**：便签通过 IPC 提交新增/完成操作，主窗口将其应用到当前会话数据；确认消息在保存返回后发送。新增任务使用稳定操作 ID，保存失败重试不会重复创建。
3. **最小投影**：任务窗口只收到任务概要，安全速记窗口只收到名称、分类、脱敏提示及既有密文；账号 token、settings、主密码及解锁明文不广播。
4. **解锁隔离**：解密沿用现有 `vaultCrypto.js`，仅在安全速记便签本地进行。解锁后 2 分钟自动锁定；隐藏、最小化、会话失效、账号变化或密文更新会清除解锁状态。已开始但尚未结束的解密也不能越过隐藏/会话切换重新显示明文。
5. **剪贴板**：复制前抑制捕获，主进程在 30 秒后核对指纹再清理；不会清除随后复制的不同内容。定时器中只保留指纹，不保留敏感明文。
6. **会话边界**：主窗口刷新或退出账号会使便签缓存失效，旧 scope 的操作会被拒绝。云端离线保存继续沿用原有数据会话与同步机制。

窗口偏好单独保存到 Electron `userData/sherlly-sticky-windows.json`，不会混入业务数据或同步到其他设备。

## 代码入口

- `electron/stickyWindows.cjs`：窗口生命周期、位置恢复、IPC 角色校验、数据投影和操作确认。
- `electron/secretClipboard.cjs`：条件式剪贴板过期清理。
- `electron/preload.cjs`：不同窗口角色的最小化桥接 API。
- `src/main.jsx`：根据 preload 窗口角色选择完整 App 或独立便签。
- `src/components/DesktopSticky.jsx`：紧凑界面和仅在当前便签内存中的解锁状态。
- `src/lib/desktopSticky.js`、`src/lib/useDesktopStickies.js`：安全数据投影、任务操作及主窗口对接。
- `src/styles.css`：便签样式，以 `desktop-sticky-page` 和 `sticky-*` 限定作用域。仓库没有对应 SCSS/Sass 源文件。

## 局部验证（不执行全量 build）

```powershell
npx vitest run src/lib/desktopSticky.test.js electron/stickyWindows.test.js electron/secretClipboard.test.js src/lib/dataSession.test.js
node --check electron/main.cjs
node --check electron/preload.cjs
node --check electron/stickyWindows.cjs
node --check electron/secretClipboard.cjs
```

真实 Electron 冒烟测试需要 Python Playwright，以及运行中的本地 Vite 服务。请用无云端连接的开发服务运行夹具测试，不要连接生产账号：

```powershell
# 终端一；仅影响此终端进程，不改 .env
$env:VITE_SHERLLY_API_URL = ""
$env:VITE_TURNSTILE_SITE_KEY = ""
npm run dev

# 终端二
python scripts/test-desktop-stickies.py --url http://127.0.0.1:5188
```

测试自动创建独立的 `appData`、`userData` 和 `sessionData`，只使用生成的测试任务/密文；退出测试实例后清理临时目录。使用 `--screenshots <目录>` 可保存默认尺寸和最小尺寸截图。

## 本地预览与发布注意事项

当前项目支持远程 renderer，默认启动可能读取 `electron/renderer-config.json` 中的线上地址。要查看本次源代码效果，先运行本地 Vite，然后在另一个 PowerShell 终端执行：

```powershell
$env:SHERLLY_RENDERER_URL = "http://127.0.0.1:5188"
& .\node_modules\electron\dist\electron.exe .
```

该直接启动方式也适用于 Electron 二进制存在、但依赖目录缺少 `path.txt` 导致 `npm run desktop` 无法解析可执行路径的环境；不需要手工改 `node_modules`。

已有安装版不会因源码修改自动更新。远程部署需同时发布支持窗口角色和 IPC 协议的新前端；离线安装包需重新构建与打包。本文的源码局部检查和冒烟测试不代表完成了生产云端账号联调或安装包验证。
