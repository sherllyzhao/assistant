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

  it("passes stable cloud IDs through the legacy Electron bridge", async () => {
    const electronApi = {
      listReminders: vi.fn().mockResolvedValue([]),
      saveReminder: vi.fn().mockResolvedValue([reminder]),
      deleteReminder: vi.fn(),
    };
    const runtime = getReminderRuntime(electronApi);

    await runtime.syncReminders([reminder]);

    expect(electronApi.saveReminder).toHaveBeenCalledWith({ ...reminder, repeatEnabled: false, repeatMinutes: 5 });
    expect(electronApi.deleteReminder).not.toHaveBeenCalled();
  });
});


describe("browser recurring notifications", () => {
  it("repeats through the selected duration and stops after disabling", async () => {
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
      const repeated = { ...reminder, repeatEnabled: true, repeatMinutes: 2 };
      await runtime.syncReminders([repeated]);
      await vi.advanceTimersByTimeAsync(15000);
      expect(NotificationMock).toHaveBeenCalledTimes(1);
      await runtime.syncReminders([repeated]);
      await vi.advanceTimersByTimeAsync(60000);
      expect(NotificationMock).toHaveBeenCalledTimes(2);
      await runtime.syncReminders([{ ...repeated, enabled: false }]);
      await vi.advanceTimersByTimeAsync(120000);
      expect(NotificationMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
