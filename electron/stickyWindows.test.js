import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStickyWindows, restoreBounds } from "./stickyWindows.cjs";

const directories = [];
afterEach(() => { vi.useRealTimers(); for (const dir of directories.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function setup(initialState) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sherlly-stickies-"));
  directories.push(directory);
  const statePath = path.join(directory, "windows.json");
  if (initialState) fs.writeFileSync(statePath, JSON.stringify(initialState));
  const instances = [];
  const cursor = { x: 0, y: 0 };
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.visible = false; this.top = options.alwaysOnTop;
      this.opacity = 1; this.ignoring = false;
      this.webContents = { send: vi.fn() }; instances.push(this);
    }
    isDestroyed() { return this.destroyed; }
    isAlwaysOnTop() { return this.top; }
    setAlwaysOnTop(value) { this.top = value; }
    getNormalBounds() { const { x, y, width, height } = this.options; return { x, y, width, height }; }
    getBounds() { return this.getNormalBounds(); }
    getContentBounds() { return this.getBounds(); }
    setBounds(bounds) { Object.assign(this.options, bounds); this.emit("resize"); }
    getMinimumSize() { return [this.options.minWidth, this.options.minHeight]; }
    setMinimumSize(minWidth, minHeight) { Object.assign(this.options, { minWidth, minHeight }); }
    setOpacity(value) { this.opacity = value; }
    setIgnoreMouseEvents(value) { this.ignoring = value; }
    isVisible() { return this.visible; }
    isMaximized() { return false; }
    isFullScreen() { return false; }
    show() { this.visible = true; this.emit("show"); }
    focus() {}
    isMinimized() { return false; }
    hide() { this.visible = false; this.emit("hide"); }
  }
  const handlers = new Map();
  const owner = { webContents: { send: vi.fn() }, isDestroyed: () => false };
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const loadRenderer = vi.fn(); const openMain = vi.fn();
  const manager = createStickyWindows({ BrowserWindow: Window,
    screen: { getPrimaryDisplay: () => ({ workArea: area }), getDisplayMatching: () => ({ workArea: area }),
      getCursorScreenPoint: () => cursor },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, statePath,
    windowOptions: { webPreferences: { contextIsolation: true, nodeIntegration: false } },
    loadRenderer, getMainWindow: () => owner, openMain, isQuitting: () => false });
  const call = (name, sender, value) => handlers.get(`sherlly:${name}`)({ sender }, value);
  const publish = (scope = "s") => call("sticky-publish", owner.webContents,
    { ready: true, scope, tasks: [{ id: "task_1" }], vaultItems: [{ id: "vault_1", encrypted: {} }], message: "" });
  return { manager, instances, owner, call, publish, statePath, openMain, loadRenderer, cursor };
}

describe("sticky window bounds", () => {
  it("restores off-screen positions inside the available work area", () => {
    expect(restoreBounds({ x: 9999, y: -200, width: 400, height: 500 }, { x: 0, y: 0, width: 1280, height: 720 }))
      .toEqual({ x: 880, y: 0, width: 400, height: 500 });
  });
  it("supports negative monitor coordinates and constrains oversized windows", () => {
    const bounds = restoreBounds({ x: -9999, y: 9999, width: 9000, height: -1 }, { x: -800, y: 50, width: 800, height: 600 });
    expect(bounds).toEqual({ x: -800, y: 330, width: 800, height: 320 });
  });
});

describe("pinned sticky display", () => {
  function open(kind = "tasks", display = {}) {
    vi.useFakeTimers();
    const app = setup({ [kind]: { x: 100, y: 100, ...display } });
    app.manager.show(kind);
    const win = app.instances[0];
    win.emit("ready-to-show");
    return { ...app, win, sender: win.webContents };
  }

  it("migrates old bounds, validates IPC and persists each window's own preferences", () => {
    const { manager, call, sender, instances, statePath, owner } = open();
    manager.show("vault");
    const vault = instances[1].webContents;
    expect(call("sticky-state", sender).display).toEqual({ mode: "fade", opacity: 35 });
    expect(call("sticky-state", vault).display).toEqual({ mode: "collapse", opacity: 35 });
    const next = { mode: "ghost", opacity: 7, kind: "vault" };
    expect(call("sticky-display", owner.webContents, next)).toBe(false);
    expect(call("sticky-hold", {}, true)).toBe(false);
    expect(call("sticky-display", sender, { mode: "unknown", opacity: 50 })).toBe(false);
    expect(call("sticky-display", sender, { mode: "fade", opacity: NaN })).toBe(false);
    expect(call("sticky-display", sender, next)).toBe(true);
    expect(call("sticky-display", vault, { mode: "normal", opacity: 99 })).toBe(true);
    const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
    expect(saved.tasks).toMatchObject({ mode: "ghost", opacity: 15 });
    expect(saved.vault).toMatchObject({ mode: "normal", opacity: 90 });
    const reopened = setup(saved); reopened.manager.show("tasks");
    expect(reopened.call("sticky-state", reopened.instances[0].webContents).display).toEqual({ mode: "ghost", opacity: 15 });
  });

  it("waits half a second, fades over 200ms, and recovers on body hover", () => {
    const { win, cursor } = open();
    vi.advanceTimersByTime(500); expect(win.opacity).toBe(1);
    vi.advanceTimersByTime(100); expect(win.opacity).toBeCloseTo(0.675);
    vi.advanceTimersByTime(100); expect(win.opacity).toBe(0.35);
    expect(win.ignoring).toBe(false);
    Object.assign(cursor, { x: 130, y: 200 });
    vi.advanceTimersByTime(250); expect(win.opacity).toBe(1);
  });

  it("repairs an unexpected native unpin without overriding an explicit unpin", () => {
    const { win, sender, call, statePath } = open("tasks", { mode: "normal", alwaysOnTop: true });
    win.top = false;
    vi.advanceTimersByTime(4999);
    expect(win.top).toBe(false);
    vi.advanceTimersByTime(1);
    expect(win.top).toBe(true);

    call("sticky-pin", sender);
    expect(win.top).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(win.top).toBe(false);
    win.emit("close", { preventDefault: vi.fn() });
    expect(JSON.parse(fs.readFileSync(statePath, "utf8")).tasks.alwaysOnTop).toBe(false);
  });

  it("leaves the ghost body click-through until the title bar is entered", () => {
    const { win, sender, cursor, call } = open("tasks", { mode: "ghost", opacity: 24 });
    vi.advanceTimersByTime(750);
    Object.assign(cursor, { x: 130, y: 143 });
    vi.advanceTimersByTime(250);
    expect(win.ignoring).toBe(true); expect(win.opacity).toBe(0.24);
    cursor.y = 142;
    vi.advanceTimersByTime(25); expect(win.ignoring).toBe(false);
    cursor.y = 200;
    vi.advanceTimersByTime(800); expect(win.opacity).toBe(1); expect(win.ignoring).toBe(false);
    cursor.x = 0;
    vi.advanceTimersByTime(800); expect(win.ignoring).toBe(true);
    call("sticky-pin", sender);
    expect(win.ignoring).toBe(false); expect(win.opacity).toBe(1); expect(vi.getTimerCount()).toBe(0);
    call("sticky-pin", sender);
    vi.advanceTimersByTime(750); expect(win.ignoring).toBe(true);
    call("sticky-display", sender, { mode: "normal", opacity: 24 });
    expect(win.ignoring).toBe(false); expect(win.opacity).toBe(1); expect(vi.getTimerCount()).toBe(1);
  });

  it("keeps the full height through collapse, hide, reuse, unpin and restart", () => {
    const { win, sender, call, statePath, cursor, manager } = open("vault", { height: 472 });
    vi.advanceTimersByTime(500);
    expect(win.getBounds().height).toBe(43);
    win.hide(); expect(vi.getTimerCount()).toBe(0);
    manager.show("vault"); expect(win.getBounds().height).toBe(472);
    vi.advanceTimersByTime(500);
    Object.assign(cursor, { x: 120, y: 121 });
    vi.advanceTimersByTime(50); expect(win.getBounds().height).toBe(472);
    expect(win.getMinimumSize()[1]).toBe(320);
    cursor.x = 0; vi.advanceTimersByTime(600);
    expect(win.getBounds().height).toBe(43);
    call("sticky-pin", sender); expect(win.getBounds().height).toBe(472);
    call("sticky-pin", sender); vi.advanceTimersByTime(500);
    win.emit("close", { preventDefault: vi.fn() });
    const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
    expect(saved.vault).toMatchObject({ height: 472, mode: "collapse" });
    const reopened = setup(saved); reopened.manager.show("vault");
    expect(reopened.instances[0].getBounds().height).toBe(472);
  });

  it("does not rewrite saved settings when hovering repeatedly over a collapsed title", () => {
    const { win, cursor } = open("vault", { width: 350, height: 405, alwaysOnTop: true, mode: "collapse", opacity: 35 });
    const write = vi.spyOn(fs, "writeFileSync");
    try {
      vi.advanceTimersByTime(550);
      expect(win.getBounds().height).toBe(43);
      Object.assign(cursor, { x: 115, y: 115 });
      vi.advanceTimersByTime(100);
      expect(win.getBounds().height).toBe(405);
      expect(write).not.toHaveBeenCalled();
      win.setBounds({ height: 480 });
      expect(write).toHaveBeenCalledTimes(1);
    } finally { write.mockRestore(); }
  });

  it("suspends effects during input and settings, and stops polling when not visible", () => {
    const { win, call, sender, manager } = open("tasks", { mode: "ghost" });
    call("sticky-hold", sender, true);
    vi.advanceTimersByTime(2000); expect(win.opacity).toBe(1); expect(win.ignoring).toBe(false);
    call("sticky-hold", sender, false);
    vi.advanceTimersByTime(750); expect(win.ignoring).toBe(true);
    manager.show("tasks"); expect(win.ignoring).toBe(false);
    call("sticky-hold", sender, true); win.emit("blur");
    vi.advanceTimersByTime(750); expect(win.ignoring).toBe(true);
    win.emit("minimize"); expect(vi.getTimerCount()).toBe(0);
    win.emit("restore"); expect(win.ignoring).toBe(false);
    win.emit("closed"); expect(vi.getTimerCount()).toBe(0);
  });
});

describe("sticky windows and IPC", () => {
  it("creates two independent frameless windows and reuses them after hiding", () => {
    const { manager, instances, loadRenderer, call } = setup();
    manager.show("tasks"); manager.show("vault");
    expect(instances).toHaveLength(2);
    expect(instances[0].options.webPreferences.additionalArguments).toEqual(["--sherlly-window=tasks"]);
    expect(instances[1].options.webPreferences.additionalArguments).toEqual(["--sherlly-window=vault"]);
    expect(instances[0].options.frame).toBe(false);
    instances[0].emit("ready-to-show");
    const preventDefault = vi.fn(); instances[0].emit("close", { preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(instances[0].visible).toBe(false);
    expect(instances[0].webContents.send).toHaveBeenCalledWith("sherlly:window-hidden");
    call("sticky-show", instances[1].webContents, "tasks");
    expect(instances).toHaveLength(2); expect(instances[0].visible).toBe(true);
    expect(loadRenderer).toHaveBeenCalledTimes(2);
  });
  it("sends an explicit lock signal on native minimize, not just document visibility", () => {
    const { manager, instances } = setup(); manager.show("vault");
    instances[0].emit("minimize");
    expect(instances[0].webContents.send).toHaveBeenCalledWith("sherlly:window-hidden");
  });
  it("remembers independent pin states and bounds", () => {
    const { manager, instances, call, statePath } = setup({ tasks: { x: 100, y: 120, width: 340, height: 420, alwaysOnTop: false } });
    manager.show("tasks"); manager.show("vault");
    expect(instances[0].options).toMatchObject({ x: 100, y: 120, width: 340, height: 420 });
    expect(call("sticky-pin", instances[0].webContents)).toBe(true);
    expect(JSON.parse(fs.readFileSync(statePath, "utf8")).tasks).toMatchObject({ x: 100, alwaysOnTop: true });
    expect(instances[1].top).toBe(true);
  });
  it("only sends task records to tasks, and encrypted vault records to vault", () => {
    const { manager, instances, call, publish } = setup();
    manager.show("tasks"); manager.show("vault"); publish();
    expect(call("sticky-state", instances[0].webContents).snapshot).toMatchObject({ tasks: [{ id: "task_1" }], vaultItems: [] });
    expect(call("sticky-state", instances[1].webContents).snapshot).toMatchObject({ tasks: [], vaultItems: [{ id: "vault_1", encrypted: {} }] });
  });
  it("does not relay unexpected top-level fields and clears malformed snapshots", () => {
    const { manager, instances, call, owner } = setup(); manager.show("tasks");
    call("sticky-publish", owner.webContents, { ready: true, scope: "s", tasks: [], vaultItems: [],
      message: "", password: "must-not-leak", authToken: "must-not-leak" });
    expect(JSON.stringify(call("sticky-state", instances[0].webContents))).not.toContain("must-not-leak");
    expect(call("sticky-publish", owner.webContents, null)).toBe(false);
    expect(call("sticky-state", instances[0].webContents).snapshot.ready).toBe(false);
  });
  it("rejects forged publishers, wrong window roles and stale scopes", () => {
    const { manager, instances, call, publish, owner } = setup(); manager.show("tasks"); manager.show("vault"); publish();
    expect(call("sticky-publish", instances[0].webContents, { ready: true, scope: "fake" })).toBe(false);
    expect(call("sticky-show", {}, "tasks")).toBe(false);
    expect(call("sticky-command", instances[0].webContents, { scope: "s", command: { type: "vault-audit" } }).ok).toBe(false);
    expect(call("sticky-command", instances[1].webContents, { scope: "old", command: { type: "vault-audit" } }).ok).toBe(false);
    expect(owner.webContents.send).not.toHaveBeenCalled();
  });
  it("forwards operations to the sole owner and only accepts the owner's acknowledgment", async () => {
    const { manager, instances, call, publish, owner } = setup(); manager.show("tasks"); publish();
    const promise = call("sticky-command", instances[0].webContents, { scope: "s", command: { type: "complete-task", id: "task_1" } });
    const [, request] = owner.webContents.send.mock.calls.at(-1);
    expect(call("sticky-reply", instances[0].webContents, { requestId: request.requestId, result: { ok: true } })).toBe(false);
    call("sticky-reply", owner.webContents, { requestId: request.requestId, result: { ok: true } });
    expect(await promise).toEqual({ ok: true });
  });
  it("invalidates pending operations and cached data when the account or owner changes", async () => {
    const { manager, instances, call, publish } = setup(); manager.show("tasks"); publish();
    const promise = call("sticky-command", instances[0].webContents, { scope: "s", command: { type: "complete-task", id: "task_1" } });
    publish("new-session"); expect((await promise).ok).toBe(false);
    manager.reset();
    expect(call("sticky-state", instances[0].webContents).snapshot).toMatchObject({ ready: false, tasks: [], vaultItems: [], scope: null });
  });
  it("returns an explicit failure instead of hanging forever if the owner stops responding", async () => {
    vi.useFakeTimers();
    const { manager, instances, call, publish } = setup(); manager.show("tasks"); publish();
    const promise = call("sticky-command", instances[0].webContents, { scope: "s", command: { type: "add-task" } });
    await vi.advanceTimersByTimeAsync(120000); expect((await promise).ok).toBe(false);
  });
  it("opens the main app with a constrained navigation target", () => {
    const { manager, instances, call, openMain } = setup(); manager.show("tasks");
    call("desktop-open-main", instances[0].webContents, { view: "arbitrary", taskId: "task_1" });
    expect(openMain).toHaveBeenCalledWith({ view: "tasks", taskId: "task_1" });
  });
});
