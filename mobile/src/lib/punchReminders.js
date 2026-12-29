import { isChinaHolidayDate } from "./chinaHolidays.js";

export const PUNCH_ENDPOINT = "https://hr.china9.cn/index.php/baseapi/punchcard/userinformation";
export const PUNCH_LABELS = ["早上签到", "中午签退", "晚上签退"];
export const DEFAULT_PUNCH_SETTINGS = { enabled: false, days: [1, 2, 3, 4, 5], times: ["08:38", "12:00", "17:40"] };

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function normalizeCookie(value) {
  if (typeof value !== "string" || value.length > 8192) return "";
  const text = value.trim().replace(/^cookie:\s*/i, "").replace(/;$/, "");
  if (!/^[\x20-\x7e]+$/.test(text) || !text.split(";").every((pair) => /^\s*[\w.-]+=[^\s;]*$/.test(pair))) return "";
  return /(?:^|;\s*)PHPSESSID=[^;]+/i.test(text) ? text : "";
}

export function normalizeTokens(value) {
  if (typeof value !== "string") return "";
  const tokens = value.trim().replace(/^tokens\s*[:=]\s*/i, "");
  return /^[\x21-\x7e]{1,256}$/.test(tokens) ? tokens : "";
}

export function normalizePunchSettings(value) {
  const { enabled, days, times } = value || {};
  if (typeof enabled !== "boolean" || !Array.isArray(days) || !days.length || days.length > 7
    || new Set(days).size !== days.length || !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    || !Array.isArray(times) || times.length !== 3 || !times.every((time) => typeof time === "string" && TIME.test(time))
    || !(times[0] < times[1] && times[1] < times[2])) return null;
  return { enabled, days: [...days].sort((left, right) => left - right), times: [...times] };
}

export function getBeijingCalendar(ms = Date.now()) {
  const local = new Date(ms + 8 * 3600_000);
  const iso = local.toISOString();
  return { date: iso.slice(0, 10), day: local.getUTCDay(), time: iso.slice(11, 16) };
}

export function parseCheckins(data, date) {
  const list = data?.checkinlist;
  if (!Array.isArray(list)) return null;
  if (data.servertime != null && (!Number.isFinite(Number(data.servertime))
    || Math.abs(Number(data.servertime)) > 1e11 || getBeijingCalendar(Number(data.servertime) * 1000).date !== date)) return null;
  const records = [null, null, null];
  for (const item of list) {
    if (typeof item?.date !== "string") return null;
    if (item.date !== date) continue;
    if (!/^[123]$/.test(String(item.order_num)) || typeof item.time !== "string" || !TIME.test(item.time)) return null;
    records[Number(item.order_num) - 1] = item.time;
  }
  return list.length && !records.some(Boolean) ? null : records;
}

export async function queryPunches(cookie, tokens, date, request = fetch) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await request(PUNCH_ENDPOINT, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ tokens }),
      signal: controller.signal,
      headers: {
        Cookie: cookie,
        Origin: "https://hr.china9.cn",
        Referer: "https://hr.china9.cn/wechat/daka.php",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    if ([401, 403].includes(response.status) || (response.status >= 300 && response.status < 400)) {
      return { blocked: true, error: `HR 拒绝访问或要求登录（HTTP ${response.status}），请检查登录和访问权限。` };
    }
    if (!response.ok) return { error: `HR 接口异常（HTTP ${response.status}）。` };
    const json = await response.json().catch(() => null);
    if ([401, 403].includes(Number(json?.code)) || /未登录|请.*登录|登录.*(过期|失效)/.test(json?.message)) {
      return { blocked: true, error: "HR 登录失效或无权访问，请检查登录和访问权限。" };
    }
    const records = Number(json?.code) === 200 && parseCheckins(json.data, date);
    return records ? { records } : { error: "未取得有效的当天打卡列表，请检查登录或接口参数。" };
  } catch {
    return { error: "无法连接 HR 服务，请检查网络。" };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createPunchSnapshot(settings, result = {}, now = Date.now()) {
  const currentSettings = normalizePunchSettings(settings) || DEFAULT_PUNCH_SETTINGS;
  const { date, time, day } = getBeijingCalendar(now);
  const current = result.date === date || result.blocked ? result : {};
  const holiday = isChinaHolidayDate(date);
  return {
    settings: currentSettings,
    configured: Boolean(result.configured),
    error: current.error || "",
    blocked: Boolean(current.blocked),
    checkedAt: current.date === date ? current.checkedAt : undefined,
    today: currentSettings.days.includes(day) && !holiday,
    slots: PUNCH_LABELS.map((label, index) => ({
      label,
      at: currentSettings.times[index],
      due: !holiday && time >= currentSettings.times[index],
      checked: current.date === date && current.checkedTime >= currentSettings.times[index],
      punched: current.records?.[index] || null,
    })),
  };
}
