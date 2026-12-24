import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createReminderStore } from "../electron/recurringReminders.cjs";

const temporaryFiles = [];

afterEach(() => {
  for (const filePath of temporaryFiles.splice(0)) {
    fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
  }
});

function createStore() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sherlly-reminders-"));
  const filePath = path.join(directory, "reminders.json");
  temporaryFiles.push(filePath);
  return createReminderStore(filePath);
}

describe("recurring reminder runtime store", () => {
  it("replaces cloud definitions while preserving the local occurrence marker", () => {
    const store = createStore();
    store.save({
      id: "reminder-1",
      title: "日报",
      time: "18:00",
      days: [1],
      enabled: true,
    });
    store.takeDue(new Date("2026-12-07T18:00:00"));

    const next = store.replace([{
      id: "reminder-1",
      title: "提交日报",
      time: "18:00",
      days: [1],
      enabled: true,
      updatedAt: "2026-12-07T10:00:00.000Z",
    }]);

    expect(next[0]).toMatchObject({
      title: "提交日报",
      lastOccurrence: "reminder-1:2026-12-07:18:00:1",
    });
    expect(store.takeDue(new Date("2026-12-07T18:00:30"))).toEqual([]);
  });

  it("removes local definitions that no longer exist in the cloud snapshot", () => {
    const store = createStore();
    store.save({
      id: "reminder-1",
      title: "日报",
      time: "18:00",
      days: [1],
      enabled: true,
    });

    expect(store.replace([])).toEqual([]);
    expect(store.hasEnabled()).toBe(false);
  });

  it("repeats until completed and stays stopped across scheduled days until unchecked", () => {
    const store = createStore();
    store.save({ id: "daily", title: "打卡", time: "18:00", days: [1], enabled: true });
    expect(store.takeDue(new Date(2026, 11, 7, 18, 0))).toHaveLength(1);
    expect(store.takeDue(new Date(2026, 11, 7, 18, 4, 59))).toHaveLength(0);
    expect(store.takeDue(new Date(2026, 11, 7, 18, 5))).toHaveLength(1);

    store.replace([{ ...store.list()[0], completedDate: "2026-12-07" }]);
    expect(store.takeDue(new Date(2026, 11, 7, 18, 10))).toHaveLength(0);
    expect(store.takeDue(new Date(2026, 11, 14, 18, 0))).toHaveLength(0);

    store.replace([{ ...store.list()[0], completedDate: "" }]);
    expect(store.takeDue(new Date(2026, 11, 14, 18, 0))).toHaveLength(1);
  });

  it("does not carry an unfinished repeat past midnight", () => {
    const store = createStore();
    store.save({ id: "night", title: "打卡", time: "23:59", days: [1], enabled: true });
    expect(store.takeDue(new Date(2026, 11, 7, 23, 59))).toHaveLength(1);
    expect(store.takeDue(new Date(2026, 11, 8, 0, 4))).toHaveLength(0);
  });

  it("preserves an active repeat across sync and stops it when disabled", () => {
    const store = createStore();
    const reminder = { id: "repeat", title: "喝水", time: "18:00", days: [1], enabled: true, repeatEnabled: true, repeatMinutes: 5 };
    store.save(reminder);
    store.takeDue(new Date("2026-12-07T18:00:00"));
    store.replace([reminder]);
    expect(store.takeDue(new Date("2026-12-07T18:05:00"))).toHaveLength(1);
    store.replace([{ ...reminder, enabled: false }]);
    expect(store.takeDue(new Date("2026-12-07T18:06:00"))).toHaveLength(0);
    store.replace([reminder]);
    expect(store.takeDue(new Date("2026-12-07T18:07:00"))).toHaveLength(0);
  });

});
