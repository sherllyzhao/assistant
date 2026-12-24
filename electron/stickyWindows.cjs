const fs = require("node:fs");

const KINDS = ["tasks", "vault"];
const EMPTY = { ready: false, scope: null, tasks: [], vaultItems: [], message: "正在连接主窗口…" };

function restoreBounds(saved = {}, area, index = 0) {
  const width = Math.min(area.width, Math.max(300, Math.min(900, Math.round(Number(saved.width) || 360))));
  const height = Math.min(area.height, Math.max(320, Math.min(1200, Math.round(Number(saved.height) || 510))));
  const fallbackX = area.x + area.width - (2 - index) * (width + 16);
  const x = Number.isFinite(saved.x) ? saved.x : fallbackX;
  const y = Number.isFinite(saved.y) ? saved.y : area.y + 48;
  return { width, height,
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - height))) };
}

function createStickyWindows({ BrowserWindow, screen, ipcMain, statePath, windowOptions,
  loadRenderer, getMainWindow, openMain, isQuitting }) {
  const windows = new Map();
  const pending = new Map();
  let snapshot = EMPTY;
  let nextRequest = 0;
  let saved = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed;
  } catch { /* first launch */ }

  const kindOf = (sender) => KINDS.find((kind) => windows.get(kind)?.webContents === sender);
  const isOwner = (sender) => getMainWindow()?.webContents === sender;
  function project(kind) {
    return { ready: snapshot.ready, scope: snapshot.scope, message: snapshot.message,
      tasks: kind === "tasks" ? snapshot.tasks : [],
      vaultItems: kind === "vault" ? snapshot.vaultItems : [] };
  }
  function sendSnapshots() {
    for (const [kind, win] of windows) {
      if (!win.isDestroyed()) win.webContents.send("sherlly:sticky-snapshot", project(kind));
    }
  }
  function reset(message = "主窗口正在重新连接，请稍候…") {
    snapshot = { ...EMPTY, message };
    sendSnapshots();
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.resolve({ ok: false, message: "主窗口或账号已变化，请确认操作结果后重试" });
    }
    pending.clear();
  }
  function persist(kind, win) {
    if (win.isDestroyed()) return;
    saved[kind] = { ...win.getNormalBounds(), alwaysOnTop: win.isAlwaysOnTop() };
    try { fs.writeFileSync(statePath, JSON.stringify(saved, null, 2), "utf8"); }
    catch (error) { console.error("Failed to save sticky window bounds:", error); }
  }
  function show(kind) {
    if (!KINDS.includes(kind)) return false;
    let win = windows.get(kind);
    if (!win || win.isDestroyed()) {
      const state = saved[kind] || {};
      const hasPosition = Number.isFinite(state.x) && Number.isFinite(state.y);
      const area = (hasPosition ? screen.getDisplayMatching({ x: state.x, y: state.y,
        width: Number(state.width) || 360, height: Number(state.height) || 510 }) : screen.getPrimaryDisplay()).workArea;
      const bounds = restoreBounds(state, area, KINDS.indexOf(kind));
      win = new BrowserWindow({ ...windowOptions, ...bounds,
        minWidth: Math.min(300, area.width), minHeight: Math.min(320, area.height),
        title: kind === "tasks" ? "任务便签 · Sherlly" : "安全速记便签 · Sherlly",
        frame: false, show: false, backgroundColor: "#202228",
        alwaysOnTop: state.alwaysOnTop !== false,
        webPreferences: { ...windowOptions.webPreferences, additionalArguments: [`--sherlly-window=${kind}`] } });
      windows.set(kind, win);
      win.once("ready-to-show", () => { win.show(); });
      win.on("move", () => persist(kind, win));
      win.on("resize", () => persist(kind, win));
      win.on("hide", () => win.webContents.send("sherlly:window-hidden"));
      win.on("minimize", () => win.webContents.send("sherlly:window-hidden"));
      win.on("close", (event) => {
        persist(kind, win);
        if (!isQuitting()) { event.preventDefault(); win.hide(); }
      });
      win.on("closed", () => windows.delete(kind));
      loadRenderer(win, kind);
    } else {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    return true;
  }

  ipcMain.handle("sherlly:sticky-show", (event, kind) => {
    if (!isOwner(event.sender) && !kindOf(event.sender)) return false;
    return show(kind);
  });
  ipcMain.handle("sherlly:desktop-open-main", (event, target = {}) => {
    if (!isOwner(event.sender) && !kindOf(event.sender)) return false;
    if (!target || typeof target !== "object") target = {};
    openMain({ view: target.view === "vault" ? "vault" : "tasks",
      taskId: typeof target.taskId === "string" ? target.taskId : "" });
    return true;
  });
  ipcMain.handle("sherlly:sticky-state", (event) => {
    const kind = kindOf(event.sender);
    if (!kind) return null;
    return { snapshot: project(kind), alwaysOnTop: windows.get(kind).isAlwaysOnTop() };
  });
  ipcMain.handle("sherlly:sticky-hide", (event) => {
    const kind = kindOf(event.sender);
    if (kind) windows.get(kind).hide();
    return Boolean(kind);
  });
  ipcMain.handle("sherlly:sticky-pin", (event) => {
    const kind = kindOf(event.sender);
    if (!kind) return false;
    const win = windows.get(kind);
    win.setAlwaysOnTop(!win.isAlwaysOnTop());
    persist(kind, win);
    return win.isAlwaysOnTop();
  });
  ipcMain.handle("sherlly:sticky-publish", (event, next) => {
    if (!isOwner(event.sender)) return false;
    if (!next || typeof next.ready !== "boolean" || !Array.isArray(next.tasks) || !Array.isArray(next.vaultItems)
      || (next.ready && typeof next.scope !== "string")) {
      reset("数据状态无效，请打开主窗口重新加载");
      return false;
    }
    if (snapshot.scope !== next.scope || !next.ready) reset();
    snapshot = next;
    sendSnapshots();
    return true;
  });
  ipcMain.handle("sherlly:sticky-command", (event, { scope, command } = {}) => {
    const kind = kindOf(event.sender);
    const allowed = kind === "tasks" ? ["add-task", "complete-task"] : kind === "vault" ? ["vault-audit"] : [];
    if (!allowed.includes(command?.type) || !snapshot.ready || scope !== snapshot.scope) {
      return { ok: false, message: "数据尚未就绪或账号已变化，请稍后重试" };
    }
    return new Promise((resolve) => {
      const requestId = ++nextRequest;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({ ok: false, message: "操作等待超时，请先确认列表中的结果，避免重复操作" });
      }, 120000);
      timer.unref?.();
      pending.set(requestId, { resolve, timer });
      const owner = getMainWindow();
      if (!owner || owner.isDestroyed()) { reset(); return; }
      owner.webContents.send("sherlly:sticky-owner-command", { requestId, scope, command });
    });
  });
  ipcMain.handle("sherlly:sticky-reply", (event, { requestId, result } = {}) => {
    if (!isOwner(event.sender)) return false;
    const request = pending.get(requestId);
    if (!request) return false;
    pending.delete(requestId);
    clearTimeout(request.timer);
    request.resolve(result);
    return true;
  });
  return { show, reset, kindOf };
}

module.exports = { createStickyWindows, restoreBounds };
