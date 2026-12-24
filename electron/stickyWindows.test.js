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
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.visible = false; this.top = options.alwaysOnTop;
      this.webContents = { send: vi.fn() }; instances.push(this);
    }
    isDestroyed() { return this.destroyed; }
    isAlwaysOnTop() { return this.top; }
    setAlwaysOnTop(value) { this.top = value; }
    getNormalBounds() { const { x, y, width, height } = this.options; return { x, y, width, height }; }
    show() { this.visible = true; }
    focus() {}
    isMinimized() { return false; }
    hide() { this.visible = false; this.emit("hide"); }
  }
  const handlers = new Map();
  const owner = { webContents: { send: vi.fn() }, isDestroyed: () => false };
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const loadRenderer = vi.fn(); const openMain = vi.fn();
  const manager = createStickyWindows({ BrowserWindow: Window,
    screen: { getPrimaryDisplay: () => ({ workArea: area }), getDisplayMatching: () => ({ workArea: area }) },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, statePath,
    windowOptions: { webPreferences: { contextIsolation: true, nodeIntegration: false } },
    loadRenderer, getMainWindow: () => owner, openMain, isQuitting: () => false });
  const call = (name, sender, value) => handlers.get(`sherlly:${name}`)({ sender }, value);
  const publish = (scope = "s") => call("sticky-publish", owner.webContents,
    { ready: true, scope, tasks: [{ id: "task_1" }], vaultItems: [{ id: "vault_1", encrypted: {} }], message: "" });
  return { manager, instances, owner, call, publish, statePath, openMain, loadRenderer };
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
