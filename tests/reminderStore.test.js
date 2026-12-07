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

    expect(electronApi.saveReminder).toHaveBeenCalledWith(reminder);
    expect(electronApi.deleteReminder).not.toHaveBeenCalled();
  });
});
