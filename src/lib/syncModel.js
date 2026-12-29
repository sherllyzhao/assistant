import { DEFAULT_FTP_CLIENT_PATH } from "./domain.js";

export const SYNC_SCHEMA_VERSION = 5;
export const MAX_SYNC_LOGS = 20;
export const EMBEDDED_IMAGE_LIMITS = Object.freeze({
  perAttachmentBytes: 2 * 1024 * 1024,
  perTaskBytes: 5 * 1024 * 1024,
  accountBytes: 20 * 1024 * 1024,
});

export const DEFAULT_SYNC_DATA = Object.freeze({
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
    soundEnabled: true,
    clipboardCaptureEnabled: false,
    calendarAutoWriteEnabled: false,
    ftpClientPath: DEFAULT_FTP_CLIENT_PATH,
    externalConnections: [],
  },
});

const entityCollections = [
  "tasks",
  "candidates",
  "logs",
  "vaultItems",
  "tools",
  "habits",
  "vaultCandidates",
  "reminders",
  "notes",
];

function normalizeTimestamp(value) {
  const timestamp = new Date(value || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function normalizeEntityList(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && item.id) : [];
}

function normalizeLogList(value) {
  return normalizeEntityList(value)
    .sort((left, right) =>
      normalizeTimestamp(left.createdAt || left.updatedAt) - normalizeTimestamp(right.createdAt || right.updatedAt))
    .slice(-MAX_SYNC_LOGS);
}

export function normalizeReminderDefinitions(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const id = String(item?.id || "").trim();
    const title = String(item?.title || "").trim().slice(0, 120);
    const time = String(item?.time || "").trim();
    const days = [...new Set(Array.isArray(item?.days) ? item.days : [])]
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      .sort((left, right) => left - right);

    if (!id || !title || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || days.length === 0) {
      return [];
    }

    const createdAt = String(item?.createdAt || "").trim();
    const updatedAt = String(item?.updatedAt || createdAt).trim();

    return [{
      id,
      title,
      time,
      days,
      enabled: item?.enabled !== false,
      repeatEnabled: item?.repeatEnabled !== false,
      repeatMinutes: 5,
      completedDate: /^\d{4}-\d{2}-\d{2}$/.test(String(item?.completedDate || "")) ? String(item.completedDate) : "",
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    }];
  });
}

export function normalizeTombstones(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const byKey = new Map();

  for (const item of value) {
    const entityType = String(item?.entityType || "").trim();
    const entityId = String(item?.entityId || "").trim();

    if (!entityType || !entityId) {
      continue;
    }

    const normalized = {
      entityType,
      entityId,
      deletedAt: item.deletedAt || new Date(0).toISOString(),
      deviceId: String(item.deviceId || ""),
    };
    const key = `${entityType}:${entityId}`;
    const existing = byKey.get(key);

    if (!existing || normalizeTimestamp(normalized.deletedAt) >= normalizeTimestamp(existing.deletedAt)) {
      byKey.set(key, normalized);
    }
  }

  return [...byKey.values()];
}

export function normalizeSyncData(data, defaults = DEFAULT_SYNC_DATA) {
  const normalized = {
    settings: {
      ...defaults.settings,
      ...(data?.settings && typeof data.settings === "object" ? data.settings : {}),
    },
    tombstones: normalizeTombstones(data?.tombstones),
  };

  for (const collection of entityCollections) {
    normalized[collection] = collection === "logs"
      ? normalizeLogList(data?.[collection])
      : collection === "reminders"
      ? normalizeReminderDefinitions(data?.[collection])
      : normalizeEntityList(data?.[collection]);
  }

  return normalized;
}

export function createTombstone(entityType, entityId, deviceId = "", deletedAt = new Date()) {
  return {
    entityType: String(entityType || "").trim(),
    entityId: String(entityId || "").trim(),
    deviceId: String(deviceId || ""),
    deletedAt: deletedAt.toISOString(),
  };
}

function mergeCollection(collection, cloudItems, localItems, tombstones) {
  const itemsById = new Map();

  for (const item of [...cloudItems, ...localItems]) {
    const existing = itemsById.get(item.id);
    const itemTime = normalizeTimestamp(item.updatedAt || item.createdAt || item.detectedAt);
    const existingTime = normalizeTimestamp(existing?.updatedAt || existing?.createdAt || existing?.detectedAt);

    if (!existing || itemTime >= existingTime) {
      itemsById.set(item.id, item);
    }
  }

  for (const tombstone of tombstones) {
    if (tombstone.entityType !== collection) {
      continue;
    }

    const item = itemsById.get(tombstone.entityId);
    const itemTime = normalizeTimestamp(item?.updatedAt || item?.createdAt || item?.detectedAt);

    if (!item || normalizeTimestamp(tombstone.deletedAt) >= itemTime) {
      itemsById.delete(tombstone.entityId);
    }
  }

  return [...itemsById.values()];
}

export function mergeSyncData(cloudData, localData) {
  const cloud = normalizeSyncData(cloudData);
  const local = normalizeSyncData(localData);
  const tombstones = normalizeTombstones([...cloud.tombstones, ...local.tombstones]);
  const mergedCollections = Object.fromEntries(entityCollections.map((collection) => [
    collection,
    mergeCollection(collection, cloud[collection], local[collection], tombstones),
  ]));
  const activeTombstones = tombstones.filter((tombstone) => {
    const item = mergedCollections[tombstone.entityType]?.find(({ id }) => id === tombstone.entityId);
    if (!item) return true;

    const itemTime = normalizeTimestamp(item.updatedAt || item.createdAt || item.detectedAt);
    return normalizeTimestamp(tombstone.deletedAt) >= itemTime;
  });
  const merged = {
    settings: {
      ...cloud.settings,
      ...local.settings,
    },
    tombstones: activeTombstones,
  };

  for (const collection of entityCollections) {
    merged[collection] = mergedCollections[collection];
  }
  return normalizeSyncData(merged);
}

function sortForStableJson(value) {
  if (Array.isArray(value)) {
    return value.map(sortForStableJson);
  }

  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = sortForStableJson(value[key]);
        return result;
      }, {});
  }

  return value;
}

export function stableStringify(value) {
  return JSON.stringify(sortForStableJson(value));
}

export async function calculateChecksum(data) {
  const bytes = new TextEncoder().encode(stableStringify(normalizeSyncData(data)));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function createSyncEnvelope(data, metadata = {}) {
  const normalized = normalizeSyncData(data);

  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    revision: Number.isInteger(metadata.revision) ? metadata.revision : 0,
    updatedAt: metadata.updatedAt || new Date().toISOString(),
    deviceId: String(metadata.deviceId || ""),
    checksum: await calculateChecksum(normalized),
    data: normalized,
  };
}

// Cloud payloads must be complete snapshots before permissive legacy normalization.
export function isSyncSnapshot(data, schemaVersion) {
  if (!data?.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) return false;
  const required = schemaVersion >= 5
    ? [...entityCollections, "tombstones"]
    : schemaVersion >= 4
      ? [...entityCollections.filter((key) => key !== "notes"), "tombstones"]
      : schemaVersion >= 3
        ? [...entityCollections.filter((key) => key !== "reminders" && key !== "notes"), "tombstones"]
        : ["tasks", "candidates", "logs", "vaultItems"];
  if (!required.every((key) => Array.isArray(data[key]))) return false;
  if ("tombstones" in data && (!Array.isArray(data.tombstones) ||
      !data.tombstones.every((item) => item?.entityType && item.entityId && item.deletedAt))) return false;
  return entityCollections.every((key) => !(key in data) ||
    (Array.isArray(data[key]) && data[key].every((item) => item && typeof item === "object" && item.id)));
}

export function parseSyncSnapshot(value, { allowLegacy = true } = {}) {
  const wrapped = value && typeof value === "object" && ("data" in value || "revision" in value || "schemaVersion" in value);
  if (wrapped) {
    const validRevision = Number.isSafeInteger(value.revision) && value.revision >= 0;
    const validSchema = Number.isInteger(value.schemaVersion) && value.schemaVersion >= 1 && value.schemaVersion <= SYNC_SCHEMA_VERSION;
    if (validRevision && validSchema && isSyncSnapshot(value.data, value.schemaVersion)) return normalizeSyncEnvelope(value);
  } else if (allowLegacy && isSyncSnapshot(value, 1)) {
    return normalizeSyncEnvelope(value);
  }
  throw new Error("云端同步响应缺少有效的数据或版本，请重试读取");
}

export function parseSyncWriteResponse(body, data, baseRevision, { allowLegacy, normalize = normalizeSyncData } = {}) {
  const envelope = parseSyncSnapshot(body, { allowLegacy });
  if (body.revision !== undefined && envelope.revision !== baseRevision && envelope.revision !== baseRevision + 1) {
    throw new Error("云端保存返回的版本不匹配");
  }
  const acknowledged = normalize(envelope.data);
  const submitted = normalize(data);
  if (stableStringify(acknowledged) !== stableStringify(submitted)) {
    const categories = {
      tasks: "任务",
      candidates: "候选",
      logs: "日志",
      vaultItems: "安全速记",
      tools: "工具",
      habits: "习惯",
      vaultCandidates: "安全速记候选",
      reminders: "提醒",
      notes: "笔记",
      tombstones: "删除记录",
      settings: "设置",
    };
    const differences = Object.keys(categories)
      .filter((key) => stableStringify(acknowledged[key]) !== stableStringify(submitted[key]))
      .map((key) => categories[key]);
    throw new Error(`云端保存回执与提交的数据不一致（${differences.join("、") || "数据"}）`);
  }
  return envelope;
}

export function missingSyncRecords(current, next) {
  const missing = [];
  for (const collection of entityCollections) {
    const retained = new Set((next[collection] || []).map((item) => item.id));
    const deletions = new Map();
    for (const entry of next.tombstones || []) {
      if (entry.entityType === collection) {
        const time = Date.parse(entry.deletedAt);
        if (Number.isFinite(time)) deletions.set(entry.entityId, Math.max(deletions.get(entry.entityId) ?? -Infinity, time));
      }
    }
    for (const item of current[collection] || []) {
      const updated = normalizeTimestamp(item.updatedAt || item.createdAt || item.detectedAt);
      if (!retained.has(item.id) && !(deletions.get(item.id) >= updated)) {
        missing.push({ entityType: collection, entityId: item.id });
      }
    }
  }
  return missing;
}

export function normalizeSyncEnvelope(value) {
  if (value?.data && typeof value.data === "object") {
    return {
      schemaVersion: Number.parseInt(value.schemaVersion || SYNC_SCHEMA_VERSION, 10),
      revision: Math.max(0, Number.parseInt(value.revision || 0, 10)),
      updatedAt: String(value.updatedAt || ""),
      deviceId: String(value.deviceId || ""),
      checksum: String(value.checksum || ""),
      data: normalizeSyncData(value.data),
    };
  }

  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    revision: 0,
    updatedAt: "",
    deviceId: "",
    checksum: "",
    data: normalizeSyncData(value),
  };
}

function getDataUrlBytes(value) {
  const dataUrl = String(value || "");

  if (!dataUrl.startsWith("data:image/")) {
    return 0;
  }

  const commaIndex = dataUrl.indexOf(",");

  if (commaIndex < 0) {
    return 0;
  }

  const metadata = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);

  if (!metadata.includes(";base64")) {
    return new TextEncoder().encode(decodeURIComponent(payload)).byteLength;
  }

  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

export function getEmbeddedImageUsage(data, limits = EMBEDDED_IMAGE_LIMITS) {
  const normalized = normalizeSyncData(data);
  const violations = [];
  let totalBytes = 0;

  for (const task of normalized.tasks) {
    let taskBytes = 0;

    for (const attachment of Array.isArray(task.attachments) ? task.attachments : []) {
      const value = String(attachment?.path || attachment?.url || "");

      if (!value.startsWith("data:image/")) {
        continue;
      }

      const bytes = getDataUrlBytes(value);
      taskBytes += bytes;
      totalBytes += bytes;

      if (bytes > limits.perAttachmentBytes) {
        violations.push({
          code: "EMBEDDED_IMAGE_ATTACHMENT_LIMIT",
          taskId: task.id,
          attachmentId: attachment.id,
          bytes,
          limitBytes: limits.perAttachmentBytes,
        });
      }
    }

    if (taskBytes > limits.perTaskBytes) {
      violations.push({
        code: "EMBEDDED_IMAGE_TASK_LIMIT",
        taskId: task.id,
        bytes: taskBytes,
        limitBytes: limits.perTaskBytes,
      });
    }
  }

  if (totalBytes > limits.accountBytes) {
    violations.push({
      code: "EMBEDDED_IMAGE_ACCOUNT_LIMIT",
      bytes: totalBytes,
      limitBytes: limits.accountBytes,
    });
  }

  return {
    totalBytes,
    limits,
    violations,
  };
}

export function getEmbeddedImageBytes(data) {
  return getEmbeddedImageUsage(data).totalBytes;
}

export function validateEmbeddedImageLimits(data, limits = EMBEDDED_IMAGE_LIMITS) {
  const usage = getEmbeddedImageUsage(data, limits);
  const violation = usage.violations[0];

  if (!violation) {
    return { ok: true, usage };
  }

  const label = violation.code === "EMBEDDED_IMAGE_ATTACHMENT_LIMIT"
    ? "单张嵌入图片"
    : violation.code === "EMBEDDED_IMAGE_TASK_LIMIT"
      ? "单个任务的嵌入图片"
      : "账号嵌入图片总量";

  return {
    ok: false,
    code: violation.code,
    message: `${label}超过限制（${Math.ceil(violation.bytes / 1024)} KB / ${Math.ceil(violation.limitBytes / 1024)} KB）`,
    usage,
  };
}
