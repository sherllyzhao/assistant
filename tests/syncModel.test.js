import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SYNC_LOGS,
  calculateChecksum,
  createSyncEnvelope,
  createTombstone,
  getEmbeddedImageUsage,
  mergeSyncData,
  missingSyncRecords,
  normalizeSyncData,
  parseSyncSnapshot,
  validateEmbeddedImageLimits,
} from "../src/lib/syncModel.js";
import { createDataSession } from "../src/lib/dataSession.js";
import { createDataExport, validateDataImport } from "../src/lib/dataPortability.js";

describe("syncModel", () => {
  it("normalizes all V5 collections", () => {
    const data = normalizeSyncData({ tasks: [{ id: "task-1" }] });

    expect(data.tasks).toHaveLength(1);
    expect(data.tools).toEqual([]);
    expect(data.habits).toEqual([]);
    expect(data.vaultCandidates).toEqual([]);
    expect(data.notes).toEqual([]);
    expect(data.tombstones).toEqual([]);
  });

  it("keeps the newest entity and honors tombstones", () => {
    const merged = mergeSyncData(
      { tasks: [{ id: "task-1", title: "cloud", updatedAt: "2026-07-16T01:00:00.000Z" }] },
      {
        tasks: [{ id: "task-1", title: "local", updatedAt: "2026-07-16T02:00:00.000Z" }],
        tombstones: [createTombstone("tasks", "task-1", "device-a", new Date("2026-07-16T03:00:00.000Z"))],
      },
    );

    expect(merged.tasks).toEqual([]);
    expect(merged.tombstones).toHaveLength(1);
  });

  it("clears an older tombstone when a newer entity update wins", () => {
    const merged = mergeSyncData(
      {
        tasks: [{ id: "task-1", title: "删除前", updatedAt: "2026-07-16T01:00:00.000Z" }],
        tombstones: [createTombstone("tasks", "task-1", "device-a", new Date("2026-07-16T02:00:00.000Z"))],
      },
      { tasks: [{ id: "task-1", title: "恢复后的更新", updatedAt: "2026-07-16T03:00:00.000Z" }] },
    );

    expect(merged.tasks).toEqual([{ id: "task-1", title: "恢复后的更新", updatedAt: "2026-07-16T03:00:00.000Z" }]);
    expect(merged.tombstones).toEqual([]);
  });

  it("keeps a deletion tombstone so a deletion-only snapshot remains syncable", () => {
    const current = normalizeSyncData({ tasks: [{ id: "task-1", updatedAt: "2026-07-16T01:00:00.000Z" }] });
    const next = mergeSyncData(current, {
      tasks: [],
      tombstones: [createTombstone("tasks", "task-1", "device-a", new Date("2026-07-16T02:00:00.000Z"))],
    });

    expect(next.tasks).toEqual([]);
    expect(next.tombstones).toHaveLength(1);
    expect(missingSyncRecords(current, next)).toEqual([]);
  });
  it("keeps only the latest logs after normalization and multi-device merges", () => {
    const logs = Array.from({ length: 25 }, (_, index) => ({
      id: `log-${index + 1}`,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
    }));

    expect(normalizeSyncData({ logs }).logs.map((log) => log.id)).toEqual(
      logs.slice(-MAX_SYNC_LOGS).map((log) => log.id),
    );

    const merged = mergeSyncData(
      { logs: logs.filter((_, index) => index % 2 === 0).reverse() },
      { logs: logs.filter((_, index) => index % 2 === 1).reverse() },
    );

    expect(merged.logs).toHaveLength(MAX_SYNC_LOGS);
    expect(merged.logs.map((log) => log.id)).toEqual(logs.slice(-MAX_SYNC_LOGS).map((log) => log.id));
  });

  it("merges the newest reminder definition and honors reminder tombstones", () => {
    const merged = mergeSyncData(
      {
        reminders: [{
          id: "reminder-1",
          title: "旧标题",
          time: "09:00",
          days: [1],
          enabled: true,
          updatedAt: "2026-12-01T01:00:00.000Z",
        }],
      },
      {
        reminders: [{
          id: "reminder-1",
          title: "新标题",
          time: "10:00",
          days: [1],
          enabled: true,
          updatedAt: "2026-12-01T02:00:00.000Z",
        }],
        tombstones: [createTombstone("reminders", "reminder-1", "device-a", new Date("2026-12-01T03:00:00.000Z"))],
      },
    );

    expect(merged.reminders).toEqual([]);
  });

  it("preserves completion and defaults legacy reminders to five-minute repeats", () => {
    const reminder = { id: "daily", title: "打卡", time: "09:00", days: [1], enabled: true, completedDate: "2026-12-07" };
    expect(normalizeSyncData({ reminders: [reminder] }).reminders[0]).toMatchObject({
      completedDate: "2026-12-07", repeatEnabled: true, repeatMinutes: 5,
    });
    expect(normalizeSyncData({ reminders: [{ ...reminder, completedDate: "invalid" }] }).reminders[0].completedDate).toBe("");
  });

  it("preserves recurring notification settings in synced reminders", () => {
    const reminder = { id: "repeat", title: "喝水", time: "09:00", days: [1], enabled: true, repeatEnabled: true, repeatMinutes: 10 };
    expect(normalizeSyncData({ reminders: [reminder] }).reminders[0]).toMatchObject({ ...reminder, repeatMinutes: 5 });
    expect(normalizeSyncData({ reminders: [{ ...reminder, repeatEnabled: false, repeatMinutes: 100 }] }).reminders[0]).toMatchObject({ repeatEnabled: false, repeatMinutes: 5 });
  });

  it("preserves a disabled repeat setting when merging a newer reminder", () => {
    const reminder = { id: "repeat", title: "喝水", time: "09:00", days: [1], enabled: true };
    const merged = mergeSyncData(
      { reminders: [{ ...reminder, repeatEnabled: true, updatedAt: "2026-12-23T01:00:00.000Z" }] },
      { reminders: [{ ...reminder, repeatEnabled: false, completedDate: "2026-12-23", updatedAt: "2026-12-23T02:00:00.000Z" }] },
    );

    expect(merged.reminders[0]).toMatchObject({ repeatEnabled: false, completedDate: "2026-12-23" });
  });

  it("merges notes as synced entities and honors note tombstones", () => {
    const merged = mergeSyncData(
      { notes: [{ id: "note-1", title: "云端", content: "内容", updatedAt: "2026-12-01T01:00:00.000Z" }] },
      { notes: [{ id: "note-1", title: "本地", content: "更新", updatedAt: "2026-12-01T02:00:00.000Z" }] },
    );
    expect(merged.notes[0].title).toBe("本地");
    expect(mergeSyncData(merged, {
      notes: [],
      tombstones: [createTombstone("notes", "note-1", "device-a", new Date("2026-12-01T03:00:00.000Z"))],
    }).notes).toEqual([]);
  });

  it("produces stable checksums and envelopes", async () => {
    const left = { tasks: [{ id: "task-1", title: "A" }], settings: { soundEnabled: false } };
    const right = { settings: { soundEnabled: false }, tasks: [{ title: "A", id: "task-1" }] };

    expect(await calculateChecksum(left)).toBe(await calculateChecksum(right));

    const envelope = await createSyncEnvelope(left, { revision: 4, deviceId: "device-a" });
    expect(envelope.revision).toBe(4);
    expect(envelope.schemaVersion).toBe(5);
    expect(envelope.checksum).toMatch(/^sha256:/);
  });

  it("measures embedded images and rejects configured limits", () => {
    const data = {
      tasks: [{
        id: "task-1",
        attachments: [{ id: "attachment-1", path: "data:image/png;base64,AAAA" }],
      }],
    };
    const limits = { perAttachmentBytes: 2, perTaskBytes: 10, accountBytes: 10 };

    expect(getEmbeddedImageUsage(data, limits).totalBytes).toBe(3);
    expect(validateEmbeddedImageLimits(data, limits)).toMatchObject({
      ok: false,
      code: "EMBEDDED_IMAGE_ATTACHMENT_LIMIT",
    });
  });

  it("exports and validates a checksum-protected document", async () => {
    const exported = await createDataExport(
      { tasks: [{ id: "task-1", title: "导出测试" }] },
      { revision: 7, appVersion: "3.0.0" },
    );
    const validated = await validateDataImport(exported);

    expect(validated.envelope.revision).toBe(7);
    expect(validated.statistics.tasks).toBe(1);

    await expect(validateDataImport({
      ...exported,
      envelope: { ...exported.envelope, checksum: "sha256:invalid" },
    })).rejects.toThrow("checksum");
  });

  it("removes plaintext vault fields from exports and imports", async () => {
    const vaultItem = {
      id: "vault-1",
      title: "测试条目",
      usernameHint: "u***",
      username: "plain-user",
      password: "plain-password",
      note: "plain-note",
      plaintext: { password: "secret" },
      encrypted: {
        version: "v1",
        algorithm: "AES-GCM",
        kdf: "PBKDF2-SHA-256",
        iterations: 210000,
        salt: "salt",
        iv: "iv",
        ciphertext: "cipher",
        masterPassword: "must-not-export",
      },
    };

    const exported = await createDataExport({ vaultItems: [vaultItem] });
    const exportedVaultItem = exported.envelope.data.vaultItems[0];

    expect(exportedVaultItem).toMatchObject({
      id: "vault-1",
      title: "测试条目",
      usernameHint: "u***",
      encrypted: { ciphertext: "cipher" },
    });
    expect(exportedVaultItem).not.toHaveProperty("username");
    expect(exportedVaultItem).not.toHaveProperty("password");
    expect(exportedVaultItem).not.toHaveProperty("note");
    expect(exportedVaultItem).not.toHaveProperty("plaintext");
    expect(exportedVaultItem.encrypted).not.toHaveProperty("masterPassword");

    const unsafeEnvelope = await createSyncEnvelope({ vaultItems: [vaultItem] });
    const validated = await validateDataImport({
      format: "sherlly-assistant-data-export",
      formatVersion: 1,
      envelope: unsafeEnvelope,
    });

    expect(validated.envelope.data.vaultItems[0]).toEqual(exportedVaultItem);
    expect(validated.envelope.checksum).toBe(await calculateChecksum(validated.envelope.data));
  });
});


describe("account data sync", () => {
  const scope = "test-account";
  const key = `sherlly-assistant:v1:data:${scope}`;
  const records = normalizeSyncData({ tasks: [{ id: "existing" }] });
  const snapshot = (revision, data = records) => ({ schemaVersion: 3, revision, data, checksum: "sha256:test" });
  const json = (body, status = 200) => Response.json(body, { status });
  let storage, api, fetchMock, display, session;

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("VITE_SHERLLY_API_URL", "https://test.invalid");
    const items = new Map();
    storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) };
    storage.setItem("sherlly-assistant:auth:v1", JSON.stringify({ user: { id: scope }, token: "test" }));
    vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: storage }));
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    api = await import("../src/lib/storage.js");
    display = vi.fn();
    session = createDataSession({ load: (options) => api.loadAppData(scope, options), save: (data, rev) => api.saveAppData(data, scope, rev), display, isSame: api.isSameData });
  });
  afterEach(() => { session.close(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it.each(["<html>unavailable</html>", "", '{"ok":true}', '{"revision":0,"schemaVersion":3,"data":{"tasks":[]}}'])
    ("keeps the loaded view and revision after invalid HTTP 200 %j", async (body) => {
      fetchMock.mockResolvedValueOnce(json(snapshot(19))).mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(json(snapshot(19)));
      await session.refresh();
      await expect(session.refresh()).rejects.toThrow();
      await session.refresh();
      expect(display).toHaveBeenCalledExactlyOnceWith(records);
      expect(api.getSyncStatus(scope).revision).toBe(19);
      expect(fetchMock.mock.calls.map(([, options]) => options.method || "GET")).toEqual(["GET", "GET", "GET"]);
    });

  it("retries a failed initial read without ever submitting the initial empty view", async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json(snapshot(7, normalizeSyncData({}))));
    await expect(session.refresh()).rejects.toThrow();
    await expect(session.edit(records)).rejects.toThrow();
    expect(display).not.toHaveBeenCalled();
    await session.refresh();
    expect(display.mock.calls[0][0].tasks).toEqual([]);
    expect(fetchMock.mock.calls.every(([, options]) => !options.method)).toBe(true);
  });

  it("reports an interrupted response body without discarding the session", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => { throw new TypeError("connection lost"); } });
    await expect(session.refresh()).rejects.toThrow("响应体读取中断");
    expect(api.getStoredAuth().token).toBe("test");
    expect(display).not.toHaveBeenCalled();
  });

  it("reports a response body timeout separately from malformed JSON", async () => {
    fetchMock.mockImplementationOnce(async (_url, options) => {
      Object.defineProperty(options.signal, "reason", { value: new DOMException("timeout", "TimeoutError") });
      return { ok: true, json: async () => { throw new DOMException("aborted", "AbortError"); } };
    });
    await expect(session.refresh()).rejects.toThrow("等待完整响应超时");
    expect(api.getStoredAuth().token).toBe("test");
    expect(display).not.toHaveBeenCalled();
  });

  it("keeps a 401 authentication error even when its body is unreadable", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => { throw new TypeError("connection lost"); } });
    await expect(session.refresh()).rejects.toMatchObject({ status: 401, code: "AUTH_REQUIRED" });
    expect(api.getStoredAuth()).toBeNull();
  });

  it("keeps an edit pending after a malformed write acknowledgement and retries it once", async () => {
    const edited = normalizeSyncData({ tasks: [{ id: "existing" }, { id: "added" }] });
    fetchMock.mockResolvedValueOnce(json(snapshot(7))).mockResolvedValueOnce(json({ ok: true }))
      .mockResolvedValueOnce(json(snapshot(7))).mockResolvedValueOnce(json(snapshot(8, edited)));
    await session.refresh();
    await expect(session.edit(edited)).resolves.toMatchObject({ pending: true });
    expect(api.getSyncStatus(scope)).toMatchObject({ revision: 7, status: "offline-pending" });
    expect(JSON.parse(storage.getItem(key)).tasks).toEqual(edited.tasks);
    await session.refresh();
    expect(storage.getItem(key)).toBeNull();
    expect(api.getSyncStatus(scope)).toMatchObject({ revision: 8, status: "synced" });
    expect(fetchMock.mock.calls.map(([, options]) => options.method || "GET")).toEqual(["GET", "PUT", "GET", "PUT"]);
  });

  it("uses the displayed revision even if another tab advanced the shared revision; rejects malformed conflicts", async () => {
    fetchMock.mockResolvedValueOnce(json(snapshot(7))).mockResolvedValueOnce(json({ envelope: {} }, 409));
    await session.refresh();
    storage.setItem(`sherlly-assistant:sync:v1:${scope}`, JSON.stringify({ revision: 12 }));
    await session.edit({ ...records, tasks: [...records.tasks, { id: "added" }] });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).baseRevision).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(storage.getItem(key)).toBeTruthy();
  });

  it("adds deletion tombstones when local-wins removes cloud records", async () => {
    api.setSyncConflictPolicy("local-wins");
    const cloud = normalizeSyncData({ tasks: [{ id: "cloud-task", updatedAt: "2026-12-10T10:00:00.000Z" }] });
    const local = normalizeSyncData({ tasks: [{ id: "local-task", updatedAt: "2026-12-11T10:00:00.000Z" }] });

    fetchMock.mockResolvedValueOnce(json(snapshot(7, cloud)))
      .mockResolvedValueOnce(json({ envelope: snapshot(8, cloud) }, 409))
      .mockImplementationOnce(async (_url, options) => {
        const payload = JSON.parse(options.body);
        return json(snapshot(9, payload.data));
      });

    await session.refresh();
    await expect(session.edit(local)).resolves.toMatchObject({ revision: 9 });

    const retryPayload = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(retryPayload.baseRevision).toBe(8);
    expect(retryPayload.data.tasks).toEqual(local.tasks);
    expect(retryPayload.data.tombstones).toEqual([
      expect.objectContaining({ entityType: "tasks", entityId: "cloud-task" }),
    ]);
  });

  it("accepts cloud defaults when local-wins uploads a legacy pending snapshot", async () => {
    api.setSyncConflictPolicy("local-wins");
    fetchMock.mockResolvedValueOnce(json(snapshot(7)))
      .mockResolvedValueOnce(json(snapshot(8)))
      .mockImplementationOnce(async (_url, options) =>
        json(await createSyncEnvelope(JSON.parse(options.body).data, { revision: 9 })));
    await session.refresh();
    storage.setItem(key, JSON.stringify({ tasks: [{ id: "local" }], settings: { soundEnabled: false } }));

    await expect(session.refresh()).resolves.toMatchObject({ revision: 9 });
    const submitted = JSON.parse(fetchMock.mock.calls[2][1].body).data;
    expect(submitted.settings).toMatchObject({ soundEnabled: false, clipboardCaptureEnabled: false });
    expect(submitted.tombstones).toEqual([expect.objectContaining({ entityType: "tasks", entityId: "existing" })]);
    expect(storage.getItem(key)).toBeNull();
    expect(api.getSyncStatus(scope)).toMatchObject({ status: "synced", revision: 9 });
  });

  it.each([false, true])("keeps mismatched data pending and allows retry (conflict: %s)", async (conflict) => {
    api.setSyncConflictPolicy("local-wins");
    const local = normalizeSyncData({
      tasks: [{ id: "existing", title: "private task" }],
      settings: { clipboardCaptureEnabled: true, ftpClientPath: "private path" },
    });
    fetchMock.mockResolvedValueOnce(json(snapshot(7))).mockResolvedValueOnce(json(snapshot(8)));
    if (conflict) fetchMock.mockResolvedValueOnce(json({ envelope: snapshot(9) }, 409));
    fetchMock.mockResolvedValueOnce(json(snapshot(9)))
      .mockResolvedValueOnce(json(snapshot(9))).mockResolvedValueOnce(json(snapshot(10, local)));
    await session.refresh();
    const previous = api.getSyncStatus(scope);
    storage.setItem(key, JSON.stringify(local));

    const message = "云端保存回执与提交的数据不一致（任务、设置）";
    await expect(session.refresh()).rejects.toMatchObject({ message });
    expect(api.getSyncStatus(scope)).toEqual({ ...previous, status: "offline-pending", message });
    expect(JSON.parse(storage.getItem(key))).toEqual(local);
    await expect(session.refresh()).resolves.toMatchObject({ revision: 10 });
    expect(storage.getItem(key)).toBeNull();
    expect(api.getSyncStatus(scope)).toMatchObject({ status: "synced", message: "", revision: 10 });
  });

  it("shows only the mismatch category when startup falls back to a pending local copy", async () => {
    api.setSyncConflictPolicy("local-wins");
    storage.setItem(key, JSON.stringify({ tasks: [{ id: "existing", title: "private task" }] }));
    fetchMock.mockResolvedValueOnce(json(snapshot(7))).mockResolvedValueOnce(json(snapshot(8)));

    await expect(session.refresh()).resolves.toMatchObject({ pending: true });
    expect(api.getSyncStatus(scope)).toMatchObject({
      status: "offline-pending", message: "云端保存回执与提交的数据不一致（任务）",
    });
    expect(storage.getItem(key)).not.toBeNull();
  });

  it("keeps local edits during a poll and applies the merged write result", async () => {
    const edited = normalizeSyncData({ tasks: [{ id: "existing" }, { id: "local" }] });
    const cloud = normalizeSyncData({ tasks: [{ id: "existing" }, { id: "remote" }] });
    const merged = mergeSyncData(cloud, edited);
    let finishPoll;
    fetchMock.mockResolvedValueOnce(json(snapshot(7))).mockImplementationOnce(() => new Promise((resolve) => { finishPoll = resolve; }))
      .mockResolvedValueOnce(json({ envelope: snapshot(8, cloud) }, 409)).mockResolvedValueOnce(json(snapshot(9, merged)));
    await session.refresh();
    const poll = session.refresh();
    await Promise.resolve();
    const write = session.edit(edited);
    finishPoll(json(snapshot(8, cloud)));
    await Promise.all([poll, write]);
    expect(fetchMock.mock.calls.slice(2).map(([, options]) => JSON.parse(options.body).baseRevision)).toEqual([7, 8]);
    expect(display).toHaveBeenLastCalledWith(merged);
  });

  it("serializes rapid edits and never displays the older write over the newer one", async () => {
    const first = normalizeSyncData({ tasks: [{ id: "existing", title: "first" }] });
    const second = normalizeSyncData({ tasks: [{ id: "existing", title: "second" }] });
    let finishWrite;
    fetchMock.mockResolvedValueOnce(json(snapshot(4))).mockImplementationOnce(() => new Promise((resolve) => { finishWrite = resolve; }))
      .mockResolvedValueOnce(json(snapshot(6, second)));
    await session.refresh();
    const write1 = session.edit(first);
    await Promise.resolve();
    const write2 = session.edit(second);
    finishWrite(json(snapshot(5, first)));
    await Promise.all([write1, write2]);
    expect(fetchMock.mock.calls.slice(1).map(([, options]) => JSON.parse(options.body).baseRevision)).toEqual([4, 5]);
    expect(display.mock.calls.map(([data]) => data.tasks[0].title)).toEqual([undefined, "first", "second"]);
  });

  it("preserves a settings-only offline edit until the exact snapshot is acknowledged", async () => {
    const empty = normalizeSyncData({});
    const changed = normalizeSyncData({ settings: { soundEnabled: false } });
    fetchMock.mockResolvedValueOnce(json(snapshot(4, empty))).mockResolvedValueOnce(json(snapshot(5, empty)))
      .mockResolvedValueOnce(json(snapshot(4, empty))).mockResolvedValueOnce(json(snapshot(5, changed)));
    await session.refresh();
    await expect(session.edit(changed)).resolves.toMatchObject({ pending: true });
    expect(JSON.parse(storage.getItem(key)).settings.soundEnabled).toBe(false);
    await session.refresh();
    expect(storage.getItem(key)).toBeNull();
    expect(display).toHaveBeenLastCalledWith(changed);
  });

  it("accepts the complete legacy Node response and rejects incomplete V3 snapshots", () => {
    const legacy = { tasks: [], candidates: [], logs: [], vaultItems: [], settings: {} };
    expect(parseSyncSnapshot(legacy).revision).toBe(0);
    expect(() => parseSyncSnapshot(legacy, { allowLegacy: false })).toThrow();
    expect(() => parseSyncSnapshot(snapshot(7, legacy))).toThrow();
    expect(() => parseSyncSnapshot(snapshot(7, { ...records, tasks: [{}] }))).toThrow();
  });

  it("accepts older snapshots without notes and requires notes in V5", () => {
    const { notes, ...v4Data } = records;

    expect(parseSyncSnapshot({ schemaVersion: 4, revision: 7, data: v4Data }).data.notes).toEqual([]);
    expect(() => parseSyncSnapshot({
      schemaVersion: 5,
      revision: 7,
      data: v4Data,
    })).toThrow();
  });
});
