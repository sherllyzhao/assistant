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
});
