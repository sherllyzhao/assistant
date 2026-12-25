import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { createReminderPopup, escapeHtml } = require("./reminderPopup.cjs");

class Window extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.destroyed = false;
    this.webContents = {};
  }
  isDestroyed() { return this.destroyed; }
  close() { this.destroyed = true; this.emit("closed"); }
  setAlwaysOnTop(...args) { this.alwaysOnTop = args; }
  loadURL(url) { this.url = url; }
  show() { this.visible = true; }
  focus() { this.focused = true; }
}

describe("reminder popup", () => {
  it("creates an independent always-on-top window centered on the work area", () => {
    const popup = createReminderPopup({
      BrowserWindow: Window,
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 100, y: 50, width: 1200, height: 800 } }) },
      preload: "C:/app/preload.cjs",
    });
    const win = popup.show({ title: "打卡-早", body: "到时间了", time: "08:39" });
    expect(win.options).toMatchObject({ x: 470, y: 325, width: 460, height: 250, alwaysOnTop: true });
    expect(win.options.webPreferences.additionalArguments).toEqual(["--sherlly-window=reminder"]);
    expect(win.options.parent).toBeUndefined();
    expect(win.alwaysOnTop).toEqual([true, "floating"]);
    expect(popup.owns(win.webContents)).toBe(true);
    win.emit("ready-to-show");
    expect(win.visible).toBe(true);
    expect(win.focused).toBe(true);
  });

  it("escapes reminder content before inserting it into the popup", () => {
    expect(escapeHtml('<img src=x onerror="bad">')).toBe("&lt;img src=x onerror=&quot;bad&quot;&gt;");
  });

  it("replaces an existing popup without leaving an orphan window", () => {
    const popup = createReminderPopup({
      BrowserWindow: Window,
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 700 } }) },
      preload: "preload.cjs",
    });
    const first = popup.show({ title: "第一条" });
    const second = popup.show({ title: "第二条" });
    expect(first.destroyed).toBe(true);
    expect(second.destroyed).toBe(false);
  });

  it("does not lose the new popup reference when the previous window closes late", () => {
    class DelayedCloseWindow extends Window {
      close() { this.destroyed = true; }
    }
    const popup = createReminderPopup({
      BrowserWindow: DelayedCloseWindow,
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 700 } }) },
      preload: "preload.cjs",
    });
    const first = popup.show({ title: "第一条" });
    const second = popup.show({ title: "第二条" });
    first.emit("closed");
    expect(popup.window).toBe(second);
    expect(popup.owns(second.webContents)).toBe(true);
  });
});
