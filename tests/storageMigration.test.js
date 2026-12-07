import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function createLocalStorage() {
  const values = new Map();
  return {
    getItem: vi.fn((key) => values.get(key) ?? null),
    removeItem: vi.fn((key) => values.delete(key)),
    setItem: vi.fn((key, value) => values.set(key, String(value))),
  };
}

describe("local Electron data loading", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_SHERLLY_API_URL", "");
    globalThis.window = {
      localStorage: createLocalStorage(),
      sherlly: {
        listReminders: vi.fn().mockResolvedValue([]),
        loadData: vi.fn().mockResolvedValue({
          tasks: [{
            id: "task-1",
            title: "本机任务",
            updatedAt: "2026-12-07T04:00:00.000Z",
          }],
        }),
      },
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete globalThis.window;
  });

  it("keeps reading the Electron data file after migration markers are set", async () => {
    const { loadAppData } = await import("../src/lib/storage.js");

    const firstLoad = await loadAppData();
    const secondLoad = await loadAppData();

    expect(firstLoad.data.tasks).toHaveLength(1);
    expect(secondLoad.data.tasks).toHaveLength(1);
    expect(window.sherlly.loadData).toHaveBeenCalledTimes(2);
  });
});
