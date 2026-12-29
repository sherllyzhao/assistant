import * as SecureStore from "expo-secure-store";
import { DEFAULT_PUNCH_SETTINGS, normalizeCookie, normalizePunchSettings, normalizeTokens } from "./punchReminders.js";

const SETTINGS_KEY = "sherlly.mobile.punch.settings.v1";
const CREDENTIALS_KEY = "sherlly.mobile.punch.credentials.v1";

export async function loadPunchSettings() {
  const value = await SecureStore.getItemAsync(SETTINGS_KEY);
  if (!value) return DEFAULT_PUNCH_SETTINGS;
  try {
    return normalizePunchSettings(JSON.parse(value)) || DEFAULT_PUNCH_SETTINGS;
  } catch {
    await SecureStore.deleteItemAsync(SETTINGS_KEY);
    return DEFAULT_PUNCH_SETTINGS;
  }
}

export async function loadPunchCredentials() {
  const value = await SecureStore.getItemAsync(CREDENTIALS_KEY);
  if (!value) return { cookie: "", tokens: "" };
  try {
    const parsed = JSON.parse(value);
    return { cookie: normalizeCookie(parsed.cookie), tokens: normalizeTokens(parsed.tokens) };
  } catch {
    await SecureStore.deleteItemAsync(CREDENTIALS_KEY);
    return { cookie: "", tokens: "" };
  }
}

export async function savePunchSettings(settings) {
  const normalized = normalizePunchSettings(settings);
  if (!normalized) throw new Error("请选择重复日期，并按早、中、晚顺序设置时间。");
  await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(normalized));
  return normalized;
}

export async function savePunchCredentials(cookie, tokens) {
  const normalizedCookie = normalizeCookie(cookie);
  const normalizedTokens = normalizeTokens(tokens);
  if (!normalizedCookie) throw new Error("请粘贴完整的 Cookie 值（包含 PHPSESSID）。");
  if (!normalizedTokens) throw new Error("请填写 Form Data 中的 tokens 值。");
  await SecureStore.setItemAsync(CREDENTIALS_KEY, JSON.stringify({ cookie: normalizedCookie, tokens: normalizedTokens }));
}

export async function clearPunchStorage() {
  await Promise.all([SecureStore.deleteItemAsync(SETTINGS_KEY), SecureStore.deleteItemAsync(CREDENTIALS_KEY)]);
}
