import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPunchReminders, normalizeCookie, parseCheckins, queryPunches } from "./punchReminders.cjs";

const dirs = [];
const now = Date.parse("2026-12-24T09:00:00+08:00");
const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

afterEach(() => dirs.splice(0).forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));

describe("punch reminders", () => {
  it("accepts only a PHP session cookie", () => {
    expect(normalizeCookie("PHPSESSID=abc; token=x")).toBe("PHPSESSID=abc; token=x");
    expect(normalizeCookie("User-Agent: nope")).toBe("");
    expect(normalizeCookie("token=x")).toBe("");
  });

  it("maps only today's three ordered checkins", () => {
    expect(parseCheckins({ servertime: Math.floor(now / 1000), checkinlist: [
      { date: "2026-12-24", order_num: 1, time: "08:28" },
      { date: "2026-12-24", order_num: 2, time: "12:02" },
      { date: "2026-12-23", order_num: 3, time: "17:40" },
    ] }, "2026-12-24")).toEqual(["08:28", "12:02", null]);
    expect(parseCheckins({ checkinlist: [{ date: "2026-12-23", order_num: 1, time: "08:28" }] }, "2026-12-24")).toBeNull();
  });

  it("reports 403 as blocked instead of missing punch", async () => {
    const result = await queryPunches("PHPSESSID=abc", "2026-12-24", async () => response(403, {}));
    expect(result.blocked).toBe(true);
    expect(result.records).toBeUndefined();
  });

  it("encrypts the cookie only after a successful query", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sherlly-punch-"));
    dirs.push(directory);
    let stored = "";
    const safeStorage = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => "unknown",
      encryptString: value => { stored = value; return Buffer.from(value, "utf8"); },
      decryptString: value => Buffer.from(value).toString("utf8"),
    };
    const notify = vi.fn();
    const request = vi.fn(async () => response(200, { code: 200, data: {
      servertime: Math.floor(now / 1000),
      checkinlist: [{ date: "2026-12-24", order_num: 1, time: "08:28" }],
    } }));
    const runtime = createPunchReminders({ file: path.join(directory, "settings.json"), safeStorage, notify, now: () => now, request });
    const saved = await runtime.save({ enabled: true, days: [1, 2, 3, 4, 5], times: ["08:35", "12:00", "17:40"], cookie: "PHPSESSID=abc" });
    expect(saved.error).toBeUndefined();
    expect(stored).toBe("PHPSESSID=abc");
    expect(runtime.snapshot().slots[0].punched).toBe("08:28");
    expect(runtime.snapshot().slots[1].punched).toBeNull();
    expect(fs.readFileSync(path.join(directory, "settings.json"), "utf8")).not.toContain("PHPSESSID");
    expect(notify).not.toHaveBeenCalled();
  });
});
