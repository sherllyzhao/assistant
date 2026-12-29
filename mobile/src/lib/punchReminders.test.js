import { describe, expect, it } from "vitest";
import {
  createPunchSnapshot,
  getBeijingCalendar,
  normalizeCookie,
  normalizePunchSettings,
  normalizeTokens,
  parseCheckins,
  queryPunches,
} from "./punchReminders.js";

describe("mobile punch reminders", () => {
  it("validates settings and credentials without leaking malformed values", () => {
    expect(normalizePunchSettings({ enabled: true, days: [1, 5], times: ["08:00", "12:00", "18:00"] })).toEqual({
      enabled: true, days: [1, 5], times: ["08:00", "12:00", "18:00"],
    });
    expect(normalizePunchSettings({ enabled: true, days: [], times: ["08:00", "12:00", "18:00"] })).toBeNull();
    expect(normalizeCookie("PHPSESSID=abc; user_id=1")).toBe("PHPSESSID=abc; user_id=1");
    expect(normalizeCookie("Authorization: Bearer secret")).toBe("");
    expect(normalizeTokens("tokens=a+b/c=")).toBe("a+b/c=");
  });

  it("parses only today's three check-in records", () => {
    expect(parseCheckins({ checkinlist: [
      { date: "2026-12-29", order_num: 1, time: "08:38" },
      { date: "2026-12-29", order_num: 3, time: "17:41" },
      { date: "2026-12-28", order_num: 2, time: "12:01" },
    ] }, "2026-12-29")).toEqual(["08:38", null, "17:41"]);
    expect(parseCheckins({ checkinlist: [{ date: "2026-12-28", order_num: 1, time: "08:38" }] }, "2026-12-29")).toBeNull();
  });

  it("classifies due and completed slots using Beijing time", () => {
    const timestamp = Date.UTC(2026, 11, 29, 4, 30);
    expect(getBeijingCalendar(timestamp)).toEqual({ date: "2026-12-29", day: 2, time: "12:30" });
    const snapshot = createPunchSnapshot({ enabled: true, days: [2], times: ["08:38", "12:00", "17:40"] }, {
      configured: true, date: "2026-12-29", checkedAt: timestamp, checkedTime: "12:30", records: ["08:38", null, null],
    }, timestamp);
    expect(snapshot.slots.map((slot) => [slot.due, slot.punched])).toEqual([[true, "08:38"], [true, null], [false, null]]);
  });

  it("skips statutory holidays but keeps make-up workdays eligible", () => {
    const holiday = createPunchSnapshot({ enabled: true, days: [4, 6], times: ["08:38", "12:00", "17:40"] }, {}, Date.UTC(2026, 9, 1, 4, 30));
    const makeUpWorkday = createPunchSnapshot({ enabled: true, days: [4, 6], times: ["08:38", "12:00", "17:40"] }, {}, Date.UTC(2026, 9, 10, 4, 30));
    expect(holiday.today).toBe(false);
    expect(holiday.slots.every((slot) => slot.due === false)).toBe(true);
    expect(makeUpWorkday.today).toBe(true);
    expect(makeUpWorkday.slots[0].due).toBe(true);
  });

  it("turns HR authorization failures into a blocked state", async () => {
    const result = await queryPunches("PHPSESSID=abc", "token", "2026-12-29", async () => ({ status: 403, ok: false, json: async () => ({}) }));
    expect(result.blocked).toBe(true);
    expect(result.error).toContain("HTTP 403");
  });
});
