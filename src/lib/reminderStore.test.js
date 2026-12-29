import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { createReminderStore } = require("../../electron/recurringReminders.cjs");
const storageKey = "sherlly-assistant:browser-reminders:v1";
const temporaryDirectories = [];
const at = (day, hour, minute, second = 0) => new Date(2026, 11, day, hour, minute, second);
const reminder = (overrides = {}) => ({
  id: "morning-check-in",
  title: "打卡-早",
  time: "08:39",
  days: [1, 2, 3, 4, 5],
  enabled: true,
  completedDate: "",
  ...overrides,
});

async function createDriver(platform, definition, now) {
  vi.setSystemTime(now);
  const notifications = [];

  if (platform === "desktop") {
    const directory = mkdtempSync(path.join(tmpdir(), "sherlly-reminder-test-"));
    temporaryDirectories.push(directory);
    const filePath = path.join(directory, "reminders.json");
    let store = createReminderStore(filePath);
    store.replace([definition]);
    const check = (date) => {
      notifications.push(...store.takeDue(date).map((item) => item.title));
    };
    check(now);
    return {
      notifications,
      check,
      sync: (next) => store.replace([next]),
      read: () => store.list()[0],
      reload(date) {
        store = createReminderStore(filePath);
        check(date);
      },
    };
  }

  const storage = new Map([[storageKey, JSON.stringify([definition])]]);
  let scheduledCheck;
  const Notification = vi.fn(function (_title, options) {
    notifications.push(options.body);
  });
  Notification.permission = "granted";
  vi.stubGlobal("Notification", Notification);
  vi.stubGlobal("window", {
    Notification,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    setInterval(callback) {
      scheduledCheck = callback;
      return 1;
    },
  });
  let runtime = (await import("./reminderStore.js")).getReminderRuntime();
  return {
    notifications,
    check(date) {
      vi.setSystemTime(date);
      scheduledCheck();
    },
    sync: (next) => runtime.syncReminders([next]),
    read: () => JSON.parse(storage.get(storageKey))[0],
    async reload(date) {
      vi.setSystemTime(date);
      vi.resetModules();
      runtime = (await import("./reminderStore.js")).getReminderRuntime();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe.each(["desktop", "browser"])("%s recurring reminders", (platform) => {
  it("fires at the scheduled minute without duplicate notifications", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 8, 39));
    expect(driver.notifications).toEqual(["打卡-早"]);
    driver.check(at(23, 8, 39, 30));
    expect(driver.notifications).toHaveLength(1);
  });

  it("catches up after a late startup and repeats after five minutes", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 10, 2));
    expect(driver.notifications).toEqual(["打卡-早"]);
    driver.check(at(23, 10, 6, 59));
    expect(driver.notifications).toHaveLength(1);
    driver.check(at(23, 10, 7));
    expect(driver.notifications).toHaveLength(2);
    driver.check(at(23, 10, 7, 1));
    expect(driver.notifications).toHaveLength(2);
  });

  it("notifies only once per selected day with repeat disabled, including after sync and restart", async () => {
    const definition = reminder({ repeatEnabled: false });
    const driver = await createDriver(platform, definition, at(23, 8, 39));
    expect(driver.notifications).toEqual(["打卡-早"]);
    expect(driver.read().repeatEnabled).toBe(false);
    driver.check(at(23, 8, 44));
    await driver.sync(definition);
    await driver.reload(at(23, 9, 0));
    driver.check(at(23, 23, 59));
    expect(driver.notifications).toHaveLength(1);
    driver.check(at(24, 8, 39));
    driver.check(at(24, 8, 44));
    expect(driver.notifications).toHaveLength(2);
    expect(driver.read().repeatEnabled).toBe(false);
  });

  it("stops repeat notifications when switched off and resumes when switched back on", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 8, 39));
    await driver.sync(reminder({ repeatEnabled: false }));
    driver.check(at(23, 8, 44));
    driver.check(at(23, 8, 49));
    expect(driver.notifications).toHaveLength(1);
    await driver.sync(reminder({ repeatEnabled: true }));
    driver.check(at(23, 8, 49));
    expect(driver.notifications).toHaveLength(2);
    driver.check(at(23, 8, 49, 1));
    expect(driver.notifications).toHaveLength(2);
    driver.check(at(23, 8, 54));
    expect(driver.notifications).toHaveLength(3);
  });

  it("does not undo completion when the repeat switch changes", async () => {
    const completed = reminder({ completedDate: "2026-12-23", repeatEnabled: false });
    const driver = await createDriver(platform, completed, at(23, 8, 39));
    await driver.sync({ ...completed, repeatEnabled: true });
    driver.check(at(23, 8, 44));
    expect(driver.notifications).toEqual([]);
    expect(driver.read().completedDate).toBe("2026-12-23");
    await driver.sync(reminder({ repeatEnabled: true }));
    driver.check(at(23, 8, 45));
    driver.check(at(23, 8, 50));
    expect(driver.notifications).toHaveLength(2);
  });

  it("waits until the scheduled time", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 8, 38, 59));
    expect(driver.notifications).toEqual([]);
    driver.check(at(23, 8, 39));
    expect(driver.notifications).toEqual(["打卡-早"]);
  });

  it("skips reminders on Chinese statutory holiday dates", async () => {
    const holiday = new Date(2026, 9, 1, 10, 0);
    const driver = await createDriver(platform, reminder({ days: [0, 1, 2, 3, 4, 5, 6] }), holiday);
    expect(driver.notifications).toEqual([]);
  });

  it("keeps make-up workdays eligible when their weekday is selected", async () => {
    const makeUpWorkday = new Date(2026, 9, 10, 10, 0);
    const driver = await createDriver(platform, reminder({ days: [0, 1, 2, 3, 4, 5, 6] }), makeUpWorkday);
    expect(driver.notifications).toEqual(["打卡-早"]);
  });

  it("does not replay a previous scheduled day on an unselected weekday", async () => {
    const driver = await createDriver(platform, reminder({ days: [2] }), at(23, 10, 2));
    driver.check(at(23, 23, 59));
    expect(driver.notifications).toEqual([]);
  });

  it("does not notify while disabled", async () => {
    const driver = await createDriver(platform, reminder({ enabled: false }), at(23, 10, 2));
    driver.check(at(23, 10, 7));
    expect(driver.notifications).toEqual([]);
  });

  it("stops when completed and resumes when completion is unchecked", async () => {
    const driver = await createDriver(platform, reminder({ completedDate: "2026-12-23" }), at(23, 10, 2));
    driver.check(at(23, 10, 7));
    expect(driver.notifications).toEqual([]);
    await driver.sync(reminder());
    driver.check(at(23, 10, 8));
    expect(driver.notifications).toHaveLength(1);
    await driver.sync(reminder({ completedDate: "2026-12-23" }));
    driver.check(at(23, 10, 13));
    expect(driver.notifications).toHaveLength(1);
  });

  it("automatically resumes a completed reminder on the next selected day", async () => {
    const driver = await createDriver(platform, reminder({ completedDate: "2026-12-22" }), at(23, 10, 2));
    expect(driver.notifications).toEqual(["打卡-早"]);
  });

  it("resets at midnight and waits for the next day's scheduled time", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 23, 59));
    expect(driver.notifications).toHaveLength(1);
    driver.check(at(24, 0, 4));
    driver.check(at(24, 8, 38, 59));
    expect(driver.notifications).toHaveLength(1);
    driver.check(at(24, 8, 39));
    expect(driver.notifications).toHaveLength(2);
  });

  it("emits only one notification when several repeat intervals were missed", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 8, 39));
    driver.check(at(23, 10, 0));
    expect(driver.notifications).toHaveLength(2);
    driver.check(at(23, 10, 0, 1));
    expect(driver.notifications).toHaveLength(2);
    expect(driver.read().nextRepeatAt).toBe(at(23, 10, 4).getTime());
    driver.check(at(23, 10, 4));
    expect(driver.notifications).toHaveLength(3);
  });

  it("preserves the repeat deadline across definition sync and restart", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 10, 2));
    await driver.sync(reminder());
    await driver.reload(at(23, 10, 3));
    expect(driver.notifications).toHaveLength(1);
    driver.check(at(23, 10, 7));
    expect(driver.notifications).toHaveLength(2);
  });

  it("resumes after disabling and enabling a reminder on the same day", async () => {
    const driver = await createDriver(platform, reminder(), at(23, 8, 39));
    await driver.sync(reminder({ enabled: false }));
    driver.check(at(23, 9, 0));
    expect(driver.notifications).toHaveLength(1);
    await driver.sync(reminder());
    driver.check(at(23, 9, 1));
    expect(driver.notifications).toHaveLength(2);
    driver.check(at(23, 9, 6));
    expect(driver.notifications).toHaveLength(3);
  });
});
