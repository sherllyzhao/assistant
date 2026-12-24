import { describe, expect, it, vi } from "vitest";
import { getReminderRuntime } from "../src/lib/reminderStore.js";

const reminder = {
  id: "reminder-1",
  title: "日报",
  time: "18:00",
  days: [1, 2, 3, 4, 5],
  enabled: true,
};

describe("reminder runtime adapter", () => {
  it("continues processing updates after a runtime sync failure", async () => {
    const syncReminders = vi.fn()
      .mockRejectedValueOnce(new Error("runtime unavailable"))
      .mockResolvedValueOnce([reminder]);
    const runtime = getReminderRuntime({ syncReminders });

    await expect(runtime.syncReminders([reminder])).rejects.toThrow("runtime unavailable");
    await expect(runtime.syncReminders([reminder])).resolves.toEqual([reminder]);
    expect(syncReminders).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("passes stable cloud IDs and repeatEnabled=%s through the legacy Electron bridge", async (repeatEnabled) => {
    const electronApi = {
      listReminders: vi.fn().mockResolvedValue([]),
      saveReminder: vi.fn().mockResolvedValue([reminder]),
      deleteReminder: vi.fn(),
    };
    const runtime = getReminderRuntime(electronApi);

    await runtime.syncReminders([{ ...reminder, repeatEnabled }]);

    expect(electronApi.saveReminder).toHaveBeenCalledWith({ ...reminder, repeatEnabled, repeatMinutes: 5, completedDate: "" });
    expect(electronApi.deleteReminder).not.toHaveBeenCalled();
  });
});


describe("browser recurring notifications", () => {
  it("repeats every five minutes and stops after marking the day complete", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 17, 59, 45));
    const values = new Map();
    const localStorage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    };
    const NotificationMock = vi.fn(function () {});
    NotificationMock.permission = "granted";
    vi.stubGlobal("Notification", NotificationMock);
    vi.stubGlobal("window", { localStorage, setInterval, Notification: NotificationMock });
    try {
      vi.resetModules();
      const { getReminderRuntime: createRuntime } = await import("../src/lib/reminderStore.js");
      const runtime = createRuntime();
      const repeated = { ...reminder, repeatEnabled: true, repeatMinutes: 5 };
      await runtime.syncReminders([repeated]);
      await vi.advanceTimersByTimeAsync(15000);
      expect(NotificationMock).toHaveBeenCalledTimes(1);
      await runtime.syncReminders([repeated]);
      await vi.advanceTimersByTimeAsync(5 * 60000);
      expect(NotificationMock).toHaveBeenCalledTimes(2);
      await runtime.syncReminders([{ ...repeated, completedDate: "2026-12-07" }]);
      await vi.advanceTimersByTimeAsync(10 * 60000);
      expect(NotificationMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
