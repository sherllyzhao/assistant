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

  it("repeats each minute through the configured duration, including across midnight", () => {
    const store = createStore();
    store.save({ id: "night", title: "休息", time: "23:59", days: [1], enabled: true, repeatEnabled: true, repeatMinutes: 2 });
    expect(store.takeDue(new Date("2026-12-07T23:59:00"))).toHaveLength(1);
    expect(store.takeDue(new Date("2026-12-07T23:59:30"))).toHaveLength(0);
    expect(store.takeDue(new Date("2026-12-08T00:00:01"))).toHaveLength(1);
    expect(store.takeDue(new Date("2026-12-08T00:01:01"))).toHaveLength(1);
    expect(store.takeDue(new Date("2026-12-08T00:02:00"))).toHaveLength(0);
  });

  it("preserves an active repeat across sync and stops it when disabled", () => {
    const store = createStore();
    const reminder = { id: "repeat", title: "喝水", time: "18:00", days: [1], enabled: true, repeatEnabled: true, repeatMinutes: 5 };
    store.save(reminder);
    store.takeDue(new Date("2026-12-07T18:00:00"));
    store.replace([reminder]);
    expect(store.takeDue(new Date("2026-12-07T18:01:00"))).toHaveLength(1);
    store.replace([{ ...reminder, enabled: false }]);
    expect(store.takeDue(new Date("2026-12-07T18:02:00"))).toHaveLength(0);
    store.replace([reminder]);
    expect(store.takeDue(new Date("2026-12-07T18:03:00"))).toHaveLength(0);
  });

  it("keeps old reminders single-shot", () => {
    const store = createStore();
    store.save({ id: "old", title: "日报", time: "18:00", days: [1], enabled: true });
    expect(store.takeDue(new Date("2026-12-07T18:00:00"))).toHaveLength(1);
    expect(store.takeDue(new Date("2026-12-07T18:01:00"))).toHaveLength(0);
  });

});
