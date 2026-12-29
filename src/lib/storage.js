import { DEFAULT_FTP_CLIENT_PATH } from "./domain.js";
import {
  DEFAULT_SYNC_DATA,
  SYNC_SCHEMA_VERSION,
  createTombstone,
  mergeSyncData,
  missingSyncRecords,
  normalizeSyncData,
  parseSyncSnapshot,
  parseSyncWriteResponse,
  stableStringify,
  validateEmbeddedImageLimits,
} from "./syncModel.js";
import { loadLegacyReminderDefinitions } from "./reminderStore.js";

const fallbackStorageKey = "sherlly-assistant:v1";
const scopedFallbackStoragePrefix = "sherlly-assistant:v1:data";
const migrationStoragePrefix = "sherlly-assistant:v1:migrated";
const reminderMigrationStoragePrefix = "sherlly-assistant:reminders:migrated:v1";
const authStorageKey = "sherlly-assistant:auth:v1";
const deviceIdStorageKey = "sherlly-assistant:device:v1";
const syncStateStoragePrefix = "sherlly-assistant:sync:v1";
const dataSnapshotStoragePrefix = "sherlly-assistant:snapshot:v1";
const syncModeStorageKey = "sherlly-assistant:sync-mode:v1";
const syncConflictPolicyStorageKey = "sherlly-assistant:sync-conflict-policy:v1";
const legacyToolsStorageKey = "sherlly_tools_library";
const syncStatusEventName = "sherlly:sync-status";
const cloudApiBaseUrl = String(import.meta.env.VITE_SHERLLY_API_URL || "").replace(/\/+$/, "");
const cloudApiToken = String(import.meta.env.VITE_SHERLLY_API_TOKEN || "").trim();
const turnstileSiteKey = String(import.meta.env.VITE_TURNSTILE_SITE_KEY || "").trim();
const reminderMigrationReadFailures = new Set();

export const initialData = {
  tasks: [],
  candidates: [],
  logs: [],
  vaultItems: [],
  tools: [],
  habits: [],
  vaultCandidates: [],
  reminders: [],
  notes: [],
  tombstones: [],
  settings: {
    ...DEFAULT_SYNC_DATA.settings,
    ftpClientPath: DEFAULT_FTP_CLIENT_PATH,
  },
};

function normalizeData(data) {
  return normalizeSyncData(data, initialData);
}

function readStorageJson(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

function writeStorageJson(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function normalizeStorageScope(value) {
  return (
    String(value || "guest")
      .trim()
      .replace(/[^\w:.-]/g, "_")
      .slice(0, 80) || "guest"
  );
}

function getScopedFallbackStorageKey(scope) {
  return `${scopedFallbackStoragePrefix}:${normalizeStorageScope(scope)}`;
}

function getMigrationStorageKey(scope) {
  return `${migrationStoragePrefix}:${normalizeStorageScope(scope)}`;
}

function getReminderMigrationStorageKey(scope) {
  return `${reminderMigrationStoragePrefix}:${normalizeStorageScope(scope)}`;
}

function getSyncStateStorageKey(scope) {
  return `${syncStateStoragePrefix}:${normalizeStorageScope(scope)}`;
}

function getDataSnapshotStorageKey(scope) {
  return `${dataSnapshotStoragePrefix}:${normalizeStorageScope(scope)}`;
}

function saveDataSnapshot(scope, envelope) {
  try {
    writeStorageJson(getDataSnapshotStorageKey(scope), {
      data: normalizeData(envelope?.data),
      revision: Number.isFinite(envelope?.revision) ? envelope.revision : 0,
      updatedAt: String(envelope?.updatedAt || ""),
    });
  } catch (error) {
    // A snapshot is only a startup optimization; quota failures must not block saving.
    console.warn("Unable to cache Sherlly data snapshot", error);
  }
}

export function loadDataSnapshot(scope) {
  const snapshot = readStorageJson(getDataSnapshotStorageKey(scope));
  if (!snapshot?.data || !Number.isFinite(Number(snapshot.revision))) return null;
  return {
    data: normalizeData(snapshot.data),
    revision: Number(snapshot.revision),
    updatedAt: String(snapshot.updatedAt || ""),
  };
}

function getDeviceId() {
  const stored = String(window.localStorage.getItem(deviceIdStorageKey) || "").trim();

  if (stored) {
    return stored;
  }

  const deviceId = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(deviceIdStorageKey, deviceId);
  return deviceId;
}

export function getSyncDeviceId() {
  return getDeviceId();
}

function getSyncState(scope = getCurrentStorageScope()) {
  const stored = readStorageJson(getSyncStateStorageKey(scope));

  return {
    revision: Math.max(0, Number.parseInt(stored?.revision || 0, 10)),
    checksum: String(stored?.checksum || ""),
    updatedAt: String(stored?.updatedAt || ""),
    lastSyncedAt: String(stored?.lastSyncedAt || ""),
    status: String(stored?.status || "idle"),
    message: String(stored?.message || ""),
  };
}

function updateSyncState(scope, patch) {
  const nextState = {
    ...getSyncState(scope),
    ...patch,
  };
  writeStorageJson(getSyncStateStorageKey(scope), nextState);
  if (scope === getCurrentStorageScope()) window.dispatchEvent(new CustomEvent(syncStatusEventName, { detail: nextState }));
  return nextState;
}

export function getSyncStatus(scope = getCurrentStorageScope()) {
  return getSyncState(scope);
}

export function subscribeSyncStatus(listener) {
  const handleStatus = (event) => listener(event.detail);
  window.addEventListener(syncStatusEventName, handleStatus);
  return () => window.removeEventListener(syncStatusEventName, handleStatus);
}

function normalizeAccount(user) {
  if (!user?.id) {
    return null;
  }

  return {
    id: String(user.id),
    username: String(user.username || ""),
    displayName: String(user.displayName || user.username || ""),
  };
}

function normalizeAuthPayload(payload) {
  const user = normalizeAccount(payload?.user);
  const token = String(payload?.token || "").trim();

  if (!user || !token) {
    throw new Error("登录响应缺少账号信息");
  }

  return {
    user,
    token,
    expiresAt: String(payload?.expiresAt || ""),
  };
}

export function isCloudSyncEnabled() {
  return Boolean(cloudApiBaseUrl) && getSyncMode() === "cloud";
}

export function getSyncMode() {
  return window.localStorage.getItem(syncModeStorageKey) === "local" ? "local" : "cloud";
}

export function setSyncMode(mode) {
  const nextMode = mode === "local" ? "local" : "cloud";
  window.localStorage.setItem(syncModeStorageKey, nextMode);
  return nextMode;
}

export function getSyncConflictPolicy() {
  const policy = window.localStorage.getItem(syncConflictPolicyStorageKey);
  return ["local-wins", "cloud-wins"].includes(policy) ? policy : "merge";
}

export function setSyncConflictPolicy(policy) {
  const nextPolicy = ["local-wins", "cloud-wins"].includes(policy) ? policy : "merge";
  window.localStorage.setItem(syncConflictPolicyStorageKey, nextPolicy);
  return nextPolicy;
}

export function getTurnstileSiteKey() {
  return turnstileSiteKey;
}

export function getStoredAuth() {
  const auth = readStorageJson(authStorageKey);

  if (!auth?.token) {
    return null;
  }

  const user = normalizeAccount(auth.user);

  if (!user) {
    return null;
  }

  return {
    user,
    token: String(auth.token),
    expiresAt: String(auth.expiresAt || ""),
  };
}

export function getStoredAccount() {
  return getStoredAuth()?.user || null;
}

function saveStoredAuth(auth) {
  const normalized = normalizeAuthPayload(auth);
  writeStorageJson(authStorageKey, normalized);
  return normalized;
}

export function clearStoredAuth() {
  window.localStorage.removeItem(authStorageKey);
}

function getCurrentStorageScope() {
  return getStoredAccount()?.id || "guest";
}

function getFallbackData(scope = getCurrentStorageScope()) {
  const scopedData = readStorageJson(getScopedFallbackStorageKey(scope));
  const legacyData = readStorageJson(fallbackStorageKey);

  if (scopedData && legacyData) {
    return mergeData(scopedData, legacyData);
  }

  if (scopedData) {
    return normalizeData(scopedData);
  }

  return legacyData ? normalizeData(legacyData) : initialData;
}

function saveFallbackData(scope, data) {
  writeStorageJson(getScopedFallbackStorageKey(scope), normalizeData(data));
}

function captureFallback(scope) {
  return [getScopedFallbackStorageKey(scope), fallbackStorageKey].map((key) => [key, window.localStorage.getItem(key)]);
}

function clearSavedFallback(entries) {
  for (const [key, previous] of entries) {
    if (previous !== null && window.localStorage.getItem(key) === previous) window.localStorage.removeItem(key);
  }
}

function hasCompletedMigration(scope) {
  return window.localStorage.getItem(getMigrationStorageKey(scope)) === "true";
}

function markMigrationComplete(scope) {
  window.localStorage.setItem(getMigrationStorageKey(scope), "true");
}

function hasCompletedReminderMigration(scope) {
  return window.localStorage.getItem(getReminderMigrationStorageKey(scope)) === "true";
}

function markReminderMigrationComplete(scope) {
  if (reminderMigrationReadFailures.has(getReminderMigrationStorageKey(scope))) {
    return;
  }

  window.localStorage.setItem(getReminderMigrationStorageKey(scope), "true");
}

async function loadLocalDataForMigration(
  scope,
  baseData = getFallbackData(scope),
  shouldReadElectronData = true,
) {
  let migrationData = normalizeData(baseData);

  if (!hasCompletedMigration(scope)) {
    const legacyTools = readStorageJson(legacyToolsStorageKey);
    migrationData = mergeData(migrationData, {
      ...initialData,
      tools: Array.isArray(legacyTools) ? legacyTools : [],
    });

    if (shouldReadElectronData && window.sherlly?.loadData) {
      try {
        migrationData = mergeData(migrationData, await window.sherlly.loadData());
      } catch (error) {
        console.error(error);
      }
    }
  }

  if (!hasCompletedReminderMigration(scope)) {
    const migrationKey = getReminderMigrationStorageKey(scope);
    try {
      migrationData = mergeData(migrationData, {
        ...initialData,
        reminders: await loadLegacyReminderDefinitions(window.sherlly),
      });
      reminderMigrationReadFailures.delete(migrationKey);
    } catch (error) {
      console.error(error);
      reminderMigrationReadFailures.add(migrationKey);
    }
  }

  return migrationData;
}

function hasMeaningfulData(data) {
  const normalized = normalizeData(data);
  return [
    "tasks",
    "candidates",
    "logs",
    "vaultItems",
    "tools",
    "habits",
    "vaultCandidates",
    "reminders",
    "notes",
    "tombstones",
  ].some((collection) => normalized[collection].length > 0);
}

export function mergeData(cloudData, localData) {
  return mergeSyncData(cloudData, localData);
}

export function isSameData(left, right) {
  return stableStringify(normalizeData(left)) === stableStringify(normalizeData(right));
}

function resolveSyncConflict(cloudData, localData) {
  const policy = getSyncConflictPolicy();

  if (policy === "local-wins") {
    const resolved = normalizeData(localData);
    const missing = missingSyncRecords(normalizeData(cloudData), resolved);

    if (!missing.length) return resolved;

    return normalizeData({
      ...resolved,
      tombstones: [
        ...resolved.tombstones,
        ...missing.map(({ entityType, entityId }) => createTombstone(entityType, entityId, getSyncDeviceId())),
      ],
    });
  }
  if (policy === "cloud-wins") return normalizeData(cloudData);
  return mergeData(cloudData, localData);
}

function createAuthRequiredError(message = "请先登录 Sherlly 账号") {
  const error = new Error(message);
  error.code = "AUTH_REQUIRED";
  error.status = 401;
  return error;
}

export function isAuthRequiredError(error) {
  return error?.code === "AUTH_REQUIRED" || error?.status === 401;
}

async function parseCloudResponse(response, fallbackMessage) {
  let body = null;

  try {
    body = await response.json();
  } catch (error) {
    if (response.ok) {
      if (error.name === "SyntaxError") {
        throw new Error(`${fallbackMessage}：服务器返回的 JSON 为空或格式不完整`, { cause: error });
      }
      throw new Error(`${fallbackMessage}：响应体读取中断，请重试`, { cause: error });
    }
  }

  if (!response.ok) {
    const error = new Error(body?.message || `${fallbackMessage}：${response.status}`);
    error.status = response.status;
    error.code = body?.code || "";
    error.body = body;

    if (response.status === 401) {
      error.code = "AUTH_REQUIRED";
    }

    throw error;
  }

  return body;
}

async function requestCloud(path, options = {}) {
  const fallbackMessage = options.fallbackMessage || "云端请求失败";

  try {
    const response = await fetch(`${cloudApiBaseUrl}${path}`, {
      ...options,
      headers: getCloudHeaders(options.headers, options.authToken),
    });
    return await parseCloudResponse(response, fallbackMessage);
  } catch (error) {
    if (!error.status && options.signal?.reason?.name === "TimeoutError") {
      throw new Error(`${fallbackMessage}：等待完整响应超时，请重试`, { cause: error });
    }
    throw error;
  }
}

export async function uploadCloudAttachment(file, filename = "attachment") {
  const auth = getStoredAuth();

  if (!isCloudSyncEnabled() || !auth) {
    throw createAuthRequiredError();
  }

  return requestCloud("/api/attachments", {
    method: "POST",
    headers: {
      "Content-Type": file?.type || "application/octet-stream",
      "X-Sherlly-Filename": String(filename || "attachment").slice(0, 160),
    },
    body: file,
    fallbackMessage: "云附件上传失败",
  });
}

export async function requestCloudAi({ prompt, context = "" }) {
  if (!isCloudSyncEnabled() || !getStoredAuth()) {
    const error = new Error("云端 AI 不可用");
    error.code = "AI_UNAVAILABLE";
    throw error;
  }

  return requestCloud("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, context }),
    fallbackMessage: "云端 AI 请求失败",
  });
}

function ensureCloudIntegrationAvailable() {
  if (!isCloudSyncEnabled() || !getStoredAuth()) {
    throw createAuthRequiredError("请先登录云端账号，再连接 Google Calendar");
  }
}

export async function startGoogleCalendarOAuth() {
  ensureCloudIntegrationAvailable();
  return requestCloud("/api/integrations/google/start", {
    fallbackMessage: "启动 Google Calendar 授权失败",
  });
}

export async function getGoogleCalendarStatus() {
  ensureCloudIntegrationAvailable();
  return requestCloud("/api/integrations/google/status", {
    fallbackMessage: "读取 Google Calendar 状态失败",
  });
}

export async function getWeComStatus(scope) {
  ensureCloudIntegrationAvailable();
  const auth = requireCurrentAuth(scope);
  return requestCloud("/api/integrations/wecom/status", {
    authToken: auth.token,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    fallbackMessage: "读取企业微信状态失败",
  });
}

export async function setWeComEnabled(enabled, scope) {
  ensureCloudIntegrationAvailable();
  const auth = requireCurrentAuth(scope);
  return requestCloud("/api/integrations/wecom/settings", {
    authToken: auth.token,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
    signal: AbortSignal.timeout(15000),
    fallbackMessage: "更新企业微信接收设置失败",
  });
}

export async function disconnectGoogleCalendar() {
  ensureCloudIntegrationAvailable();
  return requestCloud("/api/integrations/google/disconnect", {
    method: "POST",
    fallbackMessage: "断开 Google Calendar 失败",
  });
}

export async function listGoogleCalendarEvents({ timeMin = "", timeMax = "" } = {}) {
  ensureCloudIntegrationAvailable();
  const params = new URLSearchParams();

  if (timeMin) {
    params.set("timeMin", timeMin);
  }

  if (timeMax) {
    params.set("timeMax", timeMax);
  }

  const query = params.toString();
  return requestCloud(`/api/integrations/google/events${query ? `?${query}` : ""}`, {
    fallbackMessage: "读取 Google Calendar 会议失败",
  });
}

function requireCurrentAuth(scope) {
  const auth = getStoredAuth();
  if (!auth || auth.user.id !== scope) throw createAuthRequiredError();
  return auth;
}

function recordSynced(scope, envelope) {
  saveDataSnapshot(scope, envelope);
  updateSyncState(scope, {
    revision: envelope.revision,
    checksum: envelope.checksum,
    updatedAt: envelope.updatedAt,
    lastSyncedAt: new Date().toISOString(),
    status: "synced",
    message: "",
  });
}

async function putCloudData(auth, data, baseRevision) {
  requireCurrentAuth(auth.user.id);
  const body = await requestCloud("/api/data", {
    method: "PUT",
    authToken: auth.token,
    signal: AbortSignal.timeout(30000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ schemaVersion: SYNC_SCHEMA_VERSION, baseRevision, deviceId: getDeviceId(), data }),
    fallbackMessage: "云端保存失败",
  });
  return parseSyncWriteResponse(body, data, baseRevision, {
    allowLegacy: baseRevision === 0 && !getSyncState(auth.user.id).checksum,
    normalize: normalizeData,
  });
}

async function saveCloudData(auth, data, baseRevision) {
  updateSyncState(auth.user.id, { status: "syncing", message: "" });
  try {
    return await putCloudData(auth, data, baseRevision);
  } catch (error) {
    if (error.status !== 409 || !error.body?.envelope) throw error;
    const current = parseSyncSnapshot(error.body.envelope, { allowLegacy: false });
    const policy = getSyncConflictPolicy();
    const message = policy === "local-wins"
      ? "检测到其他设备更新，正在用本机数据覆盖云端"
      : policy === "cloud-wins"
        ? "检测到其他设备更新，正在用云端数据覆盖本机"
        : "检测到其他设备更新，正在按更新时间自动合并";
    updateSyncState(auth.user.id, { status: "conflict-resolving", message });
    return putCloudData(auth, resolveSyncConflict(current.data, data), current.revision);
  }
}

function getCloudHeaders(headers = {}, authToken = getStoredAuth()?.token) {
  const nextHeaders = {
    ...headers,
  };

  if (cloudApiToken) {
    nextHeaders["X-Sherlly-Token"] = cloudApiToken;
  }

  if (authToken) {
    nextHeaders.Authorization = `Bearer ${authToken}`;
  }

  return nextHeaders;
}

export async function loginAccount(credentials) {
  const auth = await requestCloud("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    authToken: "",
    body: JSON.stringify({
      username: credentials?.username,
      password: credentials?.password,
      turnstileToken: credentials?.turnstileToken,
    }),
    fallbackMessage: "登录失败",
  });

  return saveStoredAuth(auth);
}

export async function registerAccount(credentials) {
  const auth = await requestCloud("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    authToken: "",
    body: JSON.stringify({
      username: credentials?.username,
      password: credentials?.password,
      displayName: credentials?.displayName,
      turnstileToken: credentials?.turnstileToken,
    }),
    fallbackMessage: "注册失败",
  });

  return saveStoredAuth(auth);
}

export async function loadCurrentAccount() {
  const auth = getStoredAuth();

  if (!auth) {
    return null;
  }

  const payload = await requestCloud("/api/auth/me", {
    fallbackMessage: "登录校验失败",
  });
  const user = normalizeAccount(payload?.user);

  if (!user) {
    clearStoredAuth();
    throw createAuthRequiredError("登录已失效，请重新登录");
  }

  saveStoredAuth({
    ...auth,
    user,
  });

  return user;
}

export async function changePassword(payload) {
  return requestCloud("/api/auth/password", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      currentPassword: payload?.currentPassword,
      nextPassword: payload?.nextPassword,
    }),
    fallbackMessage: "修改密码失败",
  });
}

export async function changeUsername(payload) {
  const result = await requestCloud("/api/auth/username", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      currentPassword: payload?.currentPassword,
      nextUsername: payload?.nextUsername,
    }),
    fallbackMessage: "修改用户名失败",
  });

  if (result?.user) {
    const auth = getStoredAuth();
    if (auth) {
      saveStoredAuth({ ...auth, user: result.user });
    }
  }

  return result;
}

export async function changeDisplayName(payload) {
  const result = await requestCloud("/api/auth/displayName", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      currentPassword: payload?.currentPassword,
      nextDisplayName: payload?.nextDisplayName,
    }),
    fallbackMessage: "修改昵称失败",
  });

  if (result?.user) {
    const auth = getStoredAuth();
    if (auth) {
      saveStoredAuth({ ...auth, user: result.user });
    }
  }

  return result;
}

export async function logoutAccount() {
  try {
    if (cloudApiBaseUrl && getStoredAuth()) {
      await requestCloud("/api/auth/logout", {
        method: "POST",
        fallbackMessage: "退出登录失败",
      });
    }
  } finally {
    clearStoredAuth();
  }
}

export async function loadAppData(scope, { allowFallback = true } = {}) {
  if (!isCloudSyncEnabled()) {
    const baseData = window.sherlly?.loadData
      ? await window.sherlly.loadData()
      : getFallbackData("guest");
    const data = await loadLocalDataForMigration("guest", baseData, false);
    markMigrationComplete("guest");
    markReminderMigrationComplete("guest");
    return { data, revision: 0 };
  }

  const auth = requireCurrentAuth(scope);
  const fallback = captureFallback(scope);
  const previous = getSyncState(scope);
  try {
    const body = await requestCloud("/api/data", {
      authToken: auth.token,
      signal: AbortSignal.timeout(30000),
      cache: "no-store",
      fallbackMessage: "云端读取失败",
    });
    let envelope = parseSyncSnapshot(body, { allowLegacy: !previous.checksum && previous.revision === 0 });
    if (envelope.revision < previous.revision) throw new Error("云端返回了较旧的数据版本，请稍后重试");
    const local = await loadLocalDataForMigration(scope);
    requireCurrentAuth(scope);
    if (hasMeaningfulData(local) || fallback.some(([, raw]) => raw !== null)) {
      const resolved = resolveSyncConflict(envelope.data, local);
      if (!isSameData(resolved, envelope.data)) envelope = await saveCloudData(auth, resolved, envelope.revision);
      clearSavedFallback(fallback);
      window.localStorage.removeItem(legacyToolsStorageKey);
    }
    markMigrationComplete(scope);
    markReminderMigrationComplete(scope);
    recordSynced(scope, envelope);
    return envelope;
  } catch (error) {
    if (isAuthRequiredError(error)) {
      if (getStoredAuth()?.token === auth.token) clearStoredAuth();
      throw error;
    }
    if (allowFallback && fallback.some(([, raw]) => raw !== null)) {
      updateSyncState(scope, { status: "offline-pending", message: error.message || "本地数据等待同步" });
      return { data: getFallbackData(scope), revision: 0, pending: true };
    }
    updateSyncState(scope, { status: "offline-pending", message: error.message || "本地数据等待同步" });
    throw error;
  }
}

export async function saveAppData(data, scope, baseRevision) {
  const normalized = normalizeData(data);
  const validation = validateEmbeddedImageLimits(normalized);
  if (!validation.ok) throw Object.assign(new Error(validation.message), { code: validation.code, status: 413 });

  if (!isCloudSyncEnabled()) {
    if (window.sherlly?.saveData) await window.sherlly.saveData(normalized);
    else saveFallbackData("guest", normalized);
    saveDataSnapshot("guest", { data: normalized, revision: 0 });
    return { data: normalized, revision: 0 };
  }

  const auth = requireCurrentAuth(scope);
  const fallback = captureFallback(scope);
  try {
    const outgoing = fallback.some(([, raw]) => raw !== null)
      ? mergeData(getFallbackData(scope), normalized) : normalized;
    const envelope = await saveCloudData(auth, outgoing, baseRevision);
    clearSavedFallback(fallback);
    recordSynced(scope, envelope);
    return envelope;
  } catch (error) {
    if (isAuthRequiredError(error)) {
      if (getStoredAuth()?.token === auth.token) clearStoredAuth();
      throw error;
    }
    const pending = captureFallback(scope).some(([, raw]) => raw !== null)
      ? mergeData(getFallbackData(scope), normalized) : normalized;
    saveFallbackData(scope, pending);
    updateSyncState(scope, { status: "offline-pending", message: error.message || "本地数据等待同步" });
    return { data: pending, revision: baseRevision, pending: true };
  }
}

export async function sendNotification(payload) {
  if (window.sherlly?.notify) {
    return window.sherlly.notify(payload);
  }

  if (!("Notification" in window)) {
    return false;
  }

  if (Notification.permission === "default") {
    await Notification.requestPermission();
  }

  if (Notification.permission === "granted") {
    new Notification(payload.title || "Sherlly Assistant", {
      body: payload.body,
      silent: payload.sound === false,
    });
    return true;
  }

  return false;
}

export async function launchAction(action) {
  if (window.sherlly?.launchAction) {
    return window.sherlly.launchAction(action);
  }

  if (action?.type === "url" && action.target) {
    window.open(action.target, "_blank", "noopener,noreferrer");
    return { ok: true };
  }

  return {
    ok: false,
    message: "当前环境不支持打开本机软件或路径，请在 Electron 桌面端使用。",
  };
}

export async function selectAttachments() {
  if (window.sherlly?.selectAttachments) {
    return window.sherlly.selectAttachments();
  }

  return {
    ok: false,
    message: "当前环境不支持选择本机附件，请在 Electron 桌面端使用。",
    filePaths: [],
  };
}

function isEmbeddedImageAttachment(filePath) {
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(String(filePath || ""));
}

export async function getAttachmentPreview(attachment) {
  const filePath = String(attachment?.path || "").trim();

  if (isEmbeddedImageAttachment(filePath)) {
    return {
      ok: true,
      imageUrl: filePath,
      name: attachment?.name || "粘贴图片",
      type: "image",
    };
  }

  if (attachment?.type !== "image") {
    return {
      ok: false,
      message: "非图片附件暂不支持预览，可以直接打开附件。",
    };
  }

  if (window.sherlly?.getAttachmentPreview) {
    return window.sherlly.getAttachmentPreview(attachment);
  }

  return {
    ok: false,
    message: "当前环境不支持本机图片预览，请在 Electron 桌面端使用。",
  };
}

function dataUrlToBlob(dataUrl) {
  const [metadata, content] = dataUrl.split(",");
  const mimeType = metadata.match(/^data:([^;]+)/i)?.[1] || "image/png";
  const binary = window.atob(content || "");
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new Blob([bytes], { type: mimeType });
}

function openEmbeddedImageAttachment(dataUrl) {
  try {
    const objectUrl = URL.createObjectURL(dataUrlToBlob(dataUrl));
    const previewWindow = window.open(objectUrl, "_blank");

    if (!previewWindow) {
      URL.revokeObjectURL(objectUrl);
      return {
        ok: false,
        message: "图片预览窗口被浏览器拦截。",
      };
    }

    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60 * 1000);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: error.message || "无法打开粘贴图片。",
    };
  }
}

export async function openAttachment(filePath) {
  if (isEmbeddedImageAttachment(filePath)) {
    return openEmbeddedImageAttachment(filePath);
  }

  if (window.sherlly?.openAttachment) {
    return window.sherlly.openAttachment(filePath);
  }

  return {
    ok: false,
    message: "当前环境不支持打开本机附件，请在 Electron 桌面端使用。",
  };
}
