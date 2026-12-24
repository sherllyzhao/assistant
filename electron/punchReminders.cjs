const fs = require("node:fs");
const path = require("node:path");

const ENDPOINT = "https://hr.china9.cn/index.php/baseapi/punchcard/userinformation";
const LABELS = ["早上签到", "中午签退", "晚上签退"];
const DEFAULTS = { enabled: false, days: [1, 2, 3, 4, 5], times: ["08:35", "12:00", "17:40"] };
const REPEAT_MS = 5 * 60_000;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// The HR calendar is always Beijing time, even if the desktop's timezone changes.
function calendar(ms) {
  const local = new Date(ms + 8 * 3600_000);
  const iso = local.toISOString();
  return { date: iso.slice(0, 10), day: local.getUTCDay(), time: iso.slice(11, 16) };
}

function settingsOf(value) {
  const { enabled, days, times } = value || {};
  if (typeof enabled !== "boolean" || !Array.isArray(days) || !days.length || days.length > 7
    || new Set(days).size !== days.length || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)
    || !Array.isArray(times) || times.length !== 3 || !times.every(t => typeof t === "string" && TIME.test(t))
    || !(times[0] < times[1] && times[1] < times[2])) return null;
  return { enabled, days, times };
}

function normalizeCookie(value) {
  if (typeof value !== "string" || value.length > 8192) return "";
  const text = value.trim().replace(/^cookie:\s*/i, "").replace(/;$/, "");
  if (!/^[\x20-\x7e]+$/.test(text) || !text.split(";").every(pair => /^\s*[\w.-]+=[^\s;]*$/.test(pair))) return "";
  return /(?:^|;\s*)PHPSESSID=[^;]+/i.test(text) ? text : "";
}

function parseCheckins(data, date) {
  const list = data?.checkinlist;
  if (!Array.isArray(list)) return null;
  if (data.servertime != null && (!Number.isFinite(Number(data.servertime))
    || Math.abs(Number(data.servertime)) > 1e11 || calendar(Number(data.servertime) * 1000).date !== date)) return null;
  const records = [null, null, null];
  for (const item of list) {
    if (typeof item?.date !== "string") return null;
    if (item.date !== date) continue;
    if (!/^[123]$/.test(String(item.order_num)) || typeof item.time !== "string" || !TIME.test(item.time)) return null;
    records[Number(item.order_num) - 1] = item.time;
  }
  // A nonempty response containing only other dates is stale, not proof of three missed punches.
  return list.length && !records.some(Boolean) ? null : records;
}

async function queryPunches(cookie, date, request = fetch) {
  try {
    const response = await request(ENDPOINT, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000),
      headers: {
        Cookie: cookie, Origin: "https://hr.china9.cn", Referer: "https://hr.china9.cn/wechat/daka.php",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest",
      },
    });
    if ([401, 403].includes(response.status) || (response.status >= 300 && response.status < 400)) {
      return { blocked: true, error: `HR 拒绝访问或要求登录（HTTP ${response.status}），请检查登录和访问权限。` };
    }
    if (!response.ok) return { error: `HR 接口异常（HTTP ${response.status}）。` };
    const json = await response.json().catch(() => null);
    if ([401, 403].includes(Number(json?.code)) || /未登录|请.*登录|登录.*(过期|失效)/.test(json?.message)) {
      return { blocked: true, error: "HR 登录失效或无权访问，请更新 Cookie 后重试。" };
    }
    const records = Number(json?.code) === 200 && parseCheckins(json.data, date);
    return records ? { records } : { error: "未取得有效的当天打卡列表，请检查登录或接口参数。" };
  } catch {
    return { error: "无法连接 HR 服务，请检查网络。" };
  }
}

function createPunchReminders({ file, safeStorage, notify, now = Date.now, request }) {
  let settings = DEFAULTS;
  let encrypted = "";
  let result = {};
  let busy = false;
  let lastDue = "";
  let nextCheck = 0;
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    const parsed = settingsOf(saved);
    if (!parsed || typeof saved.encrypted !== "string" || !saved.encrypted) throw new Error();
    settings = parsed;
    encrypted = saved.encrypted;
  } catch (error) {
    if (error.code !== "ENOENT") result = { blocked: true, error: "无法读取打卡设置，请重新配置。" };
  }

  function secure() {
    return safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== "basic_text";
  }

  function snapshot() {
    const { date, time, day } = calendar(now());
    const current = result.date === date || result.blocked ? result : {};
    return {
      settings, configured: Boolean(encrypted), error: current.error || "", blocked: Boolean(current.blocked),
      checkedAt: current.checkedAt, today: settings.days.includes(day),
      slots: LABELS.map((label, i) => ({ label, at: settings.times[i], due: time >= settings.times[i],
        punched: current.records?.[i] || null })),
    };
  }

  function record(response, date) {
    const timestamp = now();
    const { time, day } = calendar(timestamp);
    const previous = result;
    result = { ...response, date, checkedAt: timestamp };
    lastDue = date + ':' + settings.times.filter(t => t <= time).length;
    nextCheck = timestamp + REPEAT_MS;
    if (!settings.enabled || !settings.days.includes(day)) return;
    if (response.error) {
      if (!previous.error || previous.date !== date || previous.blocked !== response.blocked) {
        notify({ title: "无法核验打卡状态", body: response.error });
      }
      return;
    }
    const missing = LABELS.filter((_, i) => settings.times[i] <= time && !response.records[i]);
    if (missing.length && (previous.date !== date || previous.notified !== missing.join() || timestamp >= previous.repeatAt)) {
      notify({ title: "Sherlly 打卡提醒", body: `${missing.join("、")}尚未打卡，请及时打卡。` });
      result.notified = missing.join();
      result.repeatAt = timestamp + REPEAT_MS;
    } else if (missing.length) {
      result.notified = previous.notified;
      result.repeatAt = previous.repeatAt;
      nextCheck = previous.repeatAt;
    }
  }

  async function run(action, draft) {
    if (busy) return { error: "正在核验，请稍后再试。" };
    busy = true;
    try {
      if (action === "clear") {
        fs.rmSync(file, { force: true });
        settings = DEFAULTS;
        encrypted = "";
        result = {};
        return { state: snapshot() };
      }
      const next = action === "save" ? settingsOf(draft) : settings;
      if (!next) return { error: "请选择重复日期，并按早、中、晚顺序设置时间。" };
      const replacing = action === "save" && Boolean(draft.cookie);
      const date = calendar(now()).date;
      let response;
      let secret = encrypted;
      if (replacing) {
        const cookie = normalizeCookie(draft.cookie);
        if (!cookie) return { error: "请粘贴完整的 Cookie 值（包含 PHPSESSID），不要粘贴其他请求头。" };
        if (!secure()) return { error: "系统安全存储不可用，未保存 Cookie。" };
        response = await queryPunches(cookie, date, request);
        if (response.error) return { error: response.error };
        secret = safeStorage.encryptString(cookie).toString("base64");
      }
      if (!secret) return { error: "请先配置 Cookie。" };
      if (action === "save") {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify({ ...next, encrypted: secret }), { mode: 0o600 });
        fs.renameSync(`${file}.tmp`, file);
        encrypted = secret;
        settings = next;
        if (replacing) result = {};
        if (!next.enabled && !response) return { state: snapshot() };
      }
      if (!response) {
        let cookie;
        try {
          if (secure()) cookie = normalizeCookie(safeStorage.decryptString(Buffer.from(secret, "base64")));
        } catch { /* Never forward keychain errors to the renderer. */ }
        response = cookie ? await queryPunches(cookie, date, request)
          : { blocked: true, error: "无法解密本机 Cookie，请重新配置。" };
      }
      if (calendar(now()).date === date) record(response, date);
      return { state: snapshot() };
    } catch {
      return { error: "打卡设置或安全存储操作失败，请重试。" };
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (busy || !settings.enabled || !encrypted || result.blocked) return;
    const timestamp = now();
    const { date, day, time } = calendar(timestamp);
    if (!settings.days.includes(day)) return;
    const count = settings.times.filter(t => t <= time).length;
    if (!count || (lastDue === `${date}:${count}` && timestamp < nextCheck)) return;
    if (result.date === date && result.records?.slice(0, count).every(Boolean)) return;
    return run("refresh");
  }

  return { snapshot, tick, save: draft => run("save", draft), refresh: () => run("refresh"), clear: () => run("clear") };
}

module.exports = { createPunchReminders, normalizeCookie, parseCheckins, queryPunches };
