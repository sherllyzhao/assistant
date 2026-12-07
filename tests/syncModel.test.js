import { describe, expect, it } from "vitest";
import {
  calculateChecksum,
  createSyncEnvelope,
  createTombstone,
  getEmbeddedImageUsage,
  mergeSyncData,
  normalizeSyncData,
  validateEmbeddedImageLimits,
} from "../src/lib/syncModel.js";
import { createDataExport, validateDataImport } from "../src/lib/dataPortability.js";

describe("syncModel", () => {
  it("normalizes all V4 collections and strips device-only reminder state", () => {
    const data = normalizeSyncData({
      tasks: [{ id: "task-1" }],
      reminders: [{
        id: "reminder-1",
        title: "日报",
        time: "18:00",
        days: [5, 1, 1],
        enabled: true,
        lastOccurrence: "device-only",
      }],
    });

    expect(data.tasks).toHaveLength(1);
    expect(data.tools).toEqual([]);
    expect(data.habits).toEqual([]);
    expect(data.vaultCandidates).toEqual([]);
    expect(data.reminders).toEqual([{
      id: "reminder-1",
      title: "日报",
      time: "18:00",
      days: [1, 5],
      enabled: true,
    }]);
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

  it("produces stable checksums and envelopes", async () => {
    const left = { tasks: [{ id: "task-1", title: "A" }], settings: { soundEnabled: false } };
    const right = { settings: { soundEnabled: false }, tasks: [{ title: "A", id: "task-1" }] };

    expect(await calculateChecksum(left)).toBe(await calculateChecksum(right));

    const envelope = await createSyncEnvelope(left, { revision: 4, deviceId: "device-a" });
    expect(envelope.revision).toBe(4);
    expect(envelope.schemaVersion).toBe(4);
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
    expect(validated.statistics.reminders).toBe(0);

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
