const fs = require("node:fs");

const KINDS = ["tasks", "vault"];
const MODES = ["normal", "fade", "ghost", "collapse"];
const TITLE_HEIGHT = 43; // DIP, same as .sticky-titlebar in styles.css
const LEAVE_DELAY = 500;
const FADE_DURATION = 200;
const PIN_REPAIR_DELAY = 5000;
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

function readDisplay(kind, state) {
  const mode = MODES.includes(state?.mode) ? state.mode : (kind === "vault" ? "collapse" : "fade");
  const opacity = Number.isFinite(state?.opacity) ? Math.max(15, Math.min(90, Math.round(state.opacity))) : 35;
  return { mode, opacity };
}

// The native drag region and a click-through window don't reliably deliver DOM mouse events.
// Compare screen and window coordinates in DIP, only while an effect is active.
function createDisplayController(win, screen, kind, state) {
  let display = readDisplay(kind, state);
  let timer, outsideSince, expandedHeight;
  let pinTimer;
  let pinned = state?.alwaysOnTop !== false;
  let held = false;
  let ignoring = false;
  let opacity = 1;
  let fade = null;
  const [minWidth, minHeight] = win.getMinimumSize();

  function setCollapsed(collapsed) {
    if (Boolean(expandedHeight) === collapsed) return;
    const bounds = win.getBounds();
    if (collapsed) {
      expandedHeight = bounds.height;
      win.setMinimumSize(minWidth, TITLE_HEIGHT);
      win.setBounds({ ...bounds, height: TITLE_HEIGHT });
    } else {
      win.setBounds({ ...bounds, height: expandedHeight });
      win.setMinimumSize(minWidth, minHeight);
      expandedHeight = undefined;
    }
  }

  function setIgnoring(value) {
    if (value === ignoring) return;
    win.setIgnoreMouseEvents(value);
    ignoring = value;
  }

  function setOpacity(value) {
    if (value === opacity) return;
    win.setOpacity(value);
    opacity = value;
  }

  function checkPointer() {
    const now = Date.now();
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getContentBounds();
    const x = cursor.x - bounds.x, y = cursor.y - bounds.y;
    const inside = x >= 0 && x < bounds.width && y >= 0 && y < (ignoring ? TITLE_HEIGHT : bounds.height);
    if (inside) outsideSince = undefined;
    else outsideSince ??= now;
    const idle = !inside && now - outsideSince >= LEAVE_DELAY;
    setIgnoring(idle && display.mode === "ghost");
    setCollapsed(idle && display.mode === "collapse");

    const target = idle && display.mode !== "collapse" ? display.opacity / 100 : 1;
    if (target === opacity) fade = null;
    else {
      if (fade?.target !== target) fade = { from: opacity, target, start: now };
      const progress = Math.min(1, (now - fade.start) / FADE_DURATION);
      setOpacity(progress === 1 ? target : fade.from + (target - fade.from) * progress);
      if (progress === 1) fade = null;
    }
    timer = setTimeout(checkPointer, fade ? 20 : ignoring ? 25 : 50);
    timer.unref?.();
  }

  function stop() {
    clearTimeout(timer);
    clearTimeout(pinTimer);
    outsideSince = undefined;
    fade = null;
    pinTimer = undefined;
  }
  function schedulePinRepair() {
    clearTimeout(pinTimer);
    pinTimer = undefined;
    if (!pinned || !win.isVisible() || win.isMinimized()) return;
    pinTimer = setTimeout(() => {
      pinTimer = undefined;
      if (pinned && win.isVisible() && !win.isMinimized()) {
        if (!win.isAlwaysOnTop()) win.setAlwaysOnTop(true);
        schedulePinRepair();
      }
    }, PIN_REPAIR_DELAY);
    pinTimer.unref?.();
  }
  function refresh() {
    stop();
    if (!win.isVisible() || win.isMinimized()) return;
    schedulePinRepair();
    setIgnoring(false);
    setCollapsed(false);
    setOpacity(1);
    if (!held && pinned && win.isAlwaysOnTop() && display.mode !== "normal" && !win.isMaximized() && !win.isFullScreen()) {
      checkPointer();
    }
  }
  function hold(value) {
    if (held === value) return;
    held = value;
    refresh();
  }
  for (const event of ["show", "restore", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
    win.on(event, refresh);
  }
  win.on("blur", () => hold(false));
  win.on("hide", stop);
  win.on("minimize", stop);
  win.on("closed", stop);
  return {
    refresh, hold,
    get pinned() { return pinned; },
    setPinned(value) {
      pinned = Boolean(value);
      win.setAlwaysOnTop(pinned);
      refresh();
    },
    get display() { return display; },
    update(next) { display = readDisplay(kind, next); refresh(); },
    savedBounds() {
      const bounds = win.getNormalBounds();
      return expandedHeight ? { ...bounds, height: expandedHeight } : bounds;
    },
  };
}

function createStickyWindows({ BrowserWindow, screen, ipcMain, statePath, windowOptions,
  loadRenderer, getMainWindow, openMain, isQuitting }) {
  const windows = new Map();
  const controllers = new WeakMap();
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
    const controller = controllers.get(win);
    const next = { ...controller.savedBounds(), alwaysOnTop: controller.pinned, ...controller.display };
    // Programmatic collapse and expansion emit resize without changing the saved geometry.
    if (Object.keys(next).every((key) => saved[kind]?.[key] === next[key])) return true;
    try {
      fs.writeFileSync(statePath, JSON.stringify({ ...saved, [kind]: next }, null, 2), "utf8");
      saved[kind] = next;
      return true;
    } catch (error) {
      console.error("Failed to save sticky window settings:", error);
      return false;
    }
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
      controllers.set(win, createDisplayController(win, screen, kind, state));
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
      controllers.get(win).refresh();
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
    const win = windows.get(kind);
    const controller = controllers.get(win);
    return { snapshot: project(kind), alwaysOnTop: controller.pinned, display: controller.display };
  });
  ipcMain.handle("sherlly:sticky-display", (event, next) => {
    const kind = kindOf(event.sender);
    const win = windows.get(kind);
    if (!win || !MODES.includes(next?.mode) || !Number.isFinite(next.opacity)) return false;
    const controller = controllers.get(win);
    const previous = controller.display;
    controller.update(next);
    if (persist(kind, win)) return true;
    controller.update(previous);
    return false;
  });
  ipcMain.handle("sherlly:sticky-hold", (event, held) => {
    const win = windows.get(kindOf(event.sender));
    if (!win || typeof held !== "boolean") return false;
    controllers.get(win).hold(held);
    return true;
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
    const controller = controllers.get(win);
    controller.setPinned(!controller.pinned);
    persist(kind, win);
    return controller.pinned;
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
    const allowed = kind === "tasks" ? ["add-task", "complete-task", "update-task-status"] : kind === "vault" ? ["vault-audit"] : [];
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
