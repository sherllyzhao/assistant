import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPunchReminders, isPunchCredential, normalizeCookie, parseCheckins, queryPunches } from "./punchReminders.cjs";

const dirs = [];
const now = Date.parse("2026-12-24T09:00:00+08:00");
const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

const settings = { enabled: true, days: [1, 2, 3, 4, 5], times: ["08:38", "12:00", "17:40"] };
const credentials = { cookie: "PHPSESSID=abc", tokens: "a".repeat(32) + "U" };
const draft = { ...settings, ...credentials };

function setup() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "sherlly-punch-"));
  dirs.push(directory);
  const file = path.join(directory, "settings.json");
  const notify = vi.fn();
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: vi.fn(value => Buffer.from(value)),
    decryptString: value => value.toString(),
  };
  let timestamp = now;
  let orders = [1];
  const request = vi.fn(async () => response(200, { code: 200, data: {
    servertime: Math.floor(timestamp / 1000),
    checkinlist: orders.map(order => ({ order_num: order, time: ["08:28", "12:02", "17:40"][order - 1],
      date: new Date(timestamp + 8 * 3600_000).toISOString().slice(0, 10) })),
  } }));
  const start = () => createPunchReminders({ file, safeStorage, notify, now: () => timestamp, request });
  return {
    runtime: start(), file, notify, safeStorage, request, start,
    setTime: (time, day = 24) => { timestamp = Date.parse(`2026-12-${day}T${time}:00+08:00`); },
    setTimestamp: value => { timestamp = Date.parse(value); },
    setOrders: list => { orders = list; },
  };
}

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
    const result = await queryPunches("PHPSESSID=abc", "token", "2026-12-24", async () => response(403, {}));
    expect(result.blocked).toBe(true);
    expect(result.records).toBeUndefined();
  });

  it("keeps copied Cookie, form and standalone HR token out of clipboard candidates", () => {
    expect(isPunchCredential(credentials.cookie)).toBe(true);
    expect(isPunchCredential("tokens=" + credentials.tokens)).toBe(true);
    expect(isPunchCredential(credentials.tokens)).toBe(true);
    expect(isPunchCredential("下午打卡")).toBe(false);
  });

  it("sends a 40-byte POST form and encrypts both values without returning them", async () => {
    const { runtime, request, safeStorage, file, notify } = setup();
    const saved = await runtime.save(draft);
    expect(saved.error).toBeUndefined();
    const [url, options] = request.mock.calls[0];
    expect(url).toBe("https://hr.china9.cn/index.php/baseapi/punchcard/userinformation");
    expect(options).toMatchObject({ method: "POST", redirect: "manual", headers: { Cookie: credentials.cookie } });
    expect(options.headers["Content-Type"]).toContain("application/x-www-form-urlencoded");
    expect(options.body.toString()).toBe("tokens=" + credentials.tokens);
    expect(Buffer.byteLength(options.body.toString())).toBe(40);
    expect(JSON.parse(safeStorage.encryptString.mock.calls[0][0])).toEqual(credentials);
    for (const secret of Object.values(credentials)) {
      expect(fs.readFileSync(file, "utf8")).not.toContain(secret);
      expect(JSON.stringify(saved)).not.toContain(secret);
    }
    expect(runtime.snapshot().slots.map(slot => slot.punched)).toEqual(["08:28", null, null]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("reuses encrypted credentials after restart and does not replace them on a failed test", async () => {
    const { runtime, file, request, start } = setup();
    await runtime.save(draft);
    const before = fs.readFileSync(file, "utf8");
    request.mockResolvedValueOnce(response(403, {}));
    expect((await runtime.save({ ...settings, tokens: "other" })).error).toContain("403");
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    await start().tick();
    expect(request.mock.lastCall[1].body.get("tokens")).toBe(credentials.tokens);
    expect(request.mock.lastCall[1].headers.Cookie).toBe(credentials.cookie);
  });

  it("upgrades a legacy Cookie on token-only save and encodes reserved characters", async () => {
    const { file, request, start } = setup();
    fs.writeFileSync(file, JSON.stringify({ ...settings, encrypted: Buffer.from(credentials.cookie).toString("base64") }));
    const runtime = start();
    await runtime.tick();
    expect(runtime.snapshot().error).toContain("tokens");
    expect(request).not.toHaveBeenCalled();
    const updated = await runtime.save({ ...settings, tokens: "tokens=A+B/C=" });
    expect(updated.state.blocked).toBe(false);
    expect(request.mock.lastCall[1].headers.Cookie).toBe(credentials.cookie);
    expect(request.mock.lastCall[1].body.toString()).toBe("tokens=A%2BB%2FC%3D");
  });

  it("requires complete credentials and secure storage before connecting", async () => {
    const { runtime, request, safeStorage, file } = setup();
    expect((await runtime.save({ ...settings, cookie: credentials.cookie })).error).toContain("tokens");
    safeStorage.isEncryptionAvailable = () => false;
    expect((await runtime.save(draft)).error).toContain("安全存储");
    expect(request).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(false);
  });

  it("notifies at the first due minute, repeats after five minutes and stops when punched", async () => {
    const { runtime, notify, request, setTime, setOrders } = setup();
    setTime("08:37");
    setOrders([]);
    await runtime.save({ ...runtime.snapshot().settings, enabled: true, ...credentials });
    request.mockClear();
    await runtime.tick();
    expect(request).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    setTime("08:38");
    expect(runtime.snapshot().slots[0].checked).toBe(false);
    await runtime.tick();
    expect(request).toHaveBeenCalledTimes(1);
    expect(notify.mock.lastCall[0].body).toContain("早上签到");
    setTime("08:42");
    await runtime.refresh();
    await runtime.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    setTime("08:43");
    await runtime.tick();
    expect(notify).toHaveBeenCalledTimes(2);
    setOrders([1]);
    setTime("08:48");
    await runtime.tick();
    request.mockClear();
    setTime("11:59");
    await runtime.tick();
    expect(request).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("does not count duplicates, wakes up to check missing slots, and rolls over at Beijing midnight", async () => {
    const { runtime, notify, request, setTime, setOrders } = setup();
    setTime("12:10");
    setOrders([1, 1, 2]);
    await runtime.save(draft);
    expect(notify).not.toHaveBeenCalled();
    setTime("17:40");
    await runtime.tick();
    expect(notify.mock.lastCall[0].body).toContain("晚上签退");
    setOrders([1, 2, 3]);
    setTime("17:45");
    await runtime.tick();
    request.mockClear();
    setTime("23:59");
    await runtime.tick();
    expect(request).not.toHaveBeenCalled();
    setTime("00:00", 25);
    expect(runtime.snapshot().slots.every(slot => !slot.punched)).toBe(true);
    setTime("18:00", 25);
    setOrders([2]);
    await runtime.tick();
    expect(notify.mock.lastCall[0].body).toContain("早上签到、晚上签退");
    setTime("18:00", 26);
    await runtime.tick();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps failures distinct from missing punches, retries network errors and pauses on 403", async () => {
    const { runtime, request, notify, setTime } = setup();
    await runtime.save(draft);
    setTime("12:00");
    request.mockRejectedValueOnce(new Error("offline"));
    await runtime.tick();
    expect(runtime.snapshot().error).toContain("网络");
    request.mockResolvedValueOnce(response(200, { code: 403 }));
    setTime("12:05");
    await runtime.tick();
    expect(runtime.snapshot().blocked).toBe(true);
    setTime("12:10");
    await runtime.tick();
    expect(request).toHaveBeenCalledTimes(3);
    expect(notify.mock.calls.every(([notice]) => notice.title === "无法核验打卡状态")).toBe(true);
    await runtime.refresh();
    expect(runtime.snapshot().blocked).toBe(false);
    expect(notify.mock.lastCall[0].body).toContain("中午签退");
  });

  it("does not alert on an invalid list, stale date or redirect", async () => {
    for (const reply of [response(302, {}), response(200, { code: 200, data: {} }),
      response(200, { code: 200, data: { servertime: Math.floor(now / 1000) - 86400, checkinlist: [] } })]) {
      const { runtime, request, notify, file } = setup();
      request.mockResolvedValueOnce(reply);
      expect((await runtime.save(draft)).error).toBeTruthy();
      expect(notify).not.toHaveBeenCalled();
      expect(fs.existsSync(file)).toBe(false);
    }
  });

  it("does not poll or mark punch slots due on a Chinese statutory holiday", async () => {
    const { runtime, request, setTimestamp } = setup();
    setTimestamp("2026-10-01T08:38:00+08:00");
    await runtime.save(draft);
    request.mockClear();
    await runtime.tick();
    expect(request).not.toHaveBeenCalled();
    expect(runtime.snapshot().today).toBe(false);
    expect(runtime.snapshot().slots.every(slot => slot.due === false)).toBe(true);
  });

  it("disables polling when paused or cleared", async () => {
    const { runtime, request, setTime, file, start } = setup();
    await runtime.save(draft);
    await runtime.save({ ...settings, enabled: false });
    setTime("18:00");
    await runtime.tick();
    await runtime.clear();
    expect(fs.existsSync(file)).toBe(false);
    expect(start().snapshot().configured).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
