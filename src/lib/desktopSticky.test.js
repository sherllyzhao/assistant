import { describe, expect, it } from "vitest";
import { applyStickyCommand, createStickySnapshot } from "./desktopSticky.js";
import { createDataSession } from "./dataSession.js";

const now = new Date("2026-12-24T09:00:00.000Z");
const makeData = () => ({
  tasks: [{ id: "task_old", title: "原任务", status: "todo", priority: "normal", note: "private", updatedAt: "2026-12-23T09:00:00Z" }],
  vaultItems: [{ id: "vault_1", title: "测试账号", usernameHint: "a***", category: "website",
    encrypted: { salt: "salt", iv: "iv", ciphertext: "cipher", password: "must-not-leak" },
    unlocked: { password: "must-not-leak" }, password: "must-not-leak" }],
  logs: [], settings: { token: "must-not-leak" },
});

describe("desktop sticky projections", () => {
  it("publishes metadata and ciphertext only, not settings, notes or unlocked secrets", () => {
    const snapshot = createStickySnapshot(makeData(), { ready: true, scope: "session-1" });
    expect(snapshot.tasks[0]).not.toHaveProperty("note");
    expect(snapshot.vaultItems[0].encrypted.ciphertext).toBe("cipher");
    expect(JSON.stringify(snapshot)).not.toContain("must-not-leak");
    expect(snapshot).not.toHaveProperty("settings");
  });
  it("clears all records and the scope when logged out or still loading", () => {
    expect(createStickySnapshot(makeData(), { ready: false, scope: "old" })).toMatchObject({
      ready: false, scope: null, tasks: [], vaultItems: [],
    });
  });
  it("does not display completed or cancelled tasks", () => {
    const data = makeData();
    data.tasks.push({ id: "done", status: "done" }, { id: "cancelled", status: "cancelled" });
    expect(createStickySnapshot(data, { ready: true, scope: "s" }).tasks).toHaveLength(1);
  });
});

describe("desktop sticky commands", () => {
  it("adds a normal task with a log without replacing unrelated data", () => {
    const data = makeData();
    const next = applyStickyCommand(data, { type: "add-task", title: "  发报价  ", id: "task_new" }, now);
    expect(next.tasks[0]).toMatchObject({ id: "task_new", title: "发报价", source: "桌面便签" });
    expect(next.tasks[1]).toEqual(data.tasks[0]);
    expect(next.vaultItems).toBe(data.vaultItems);
    expect(next.logs[0]).toMatchObject({ action: "创建任务", taskId: "task_new" });
    expect(applyStickyCommand(next, { type: "add-task", title: "发报价", id: "task_new" }, now)).toEqual(next);
    expect(data.tasks).toHaveLength(1);
  });
  it("completes the latest task, preserving fields changed in the main window", () => {
    const data = makeData();
    data.tasks[0].note = "主窗口最新修改";
    const next = applyStickyCommand(data, { type: "complete-task", id: "task_old" }, now);
    expect(next.tasks[0]).toMatchObject({ status: "done", note: "主窗口最新修改", completedAt: now.toISOString() });
    expect(next.logs[0].action).toBe("完成任务");
    expect(applyStickyCommand(next, { type: "complete-task", id: "task_old" }, now)).toEqual(next);
  });
  it("updates a task status and follows the main window completion rules", () => {
    const data = makeData();
    const deferred = applyStickyCommand(data, { type: "update-task-status", id: "task_old", status: "deferred" }, now);
    expect(deferred.tasks[0]).toMatchObject({ status: "deferred", completedAt: "", updatedAt: now.toISOString() });
    expect(deferred.logs[0]).toMatchObject({ action: "修改任务", taskId: "task_old" });

    const done = applyStickyCommand(deferred, { type: "update-task-status", id: "task_old", status: "done" }, now);
    expect(done.tasks[0]).toMatchObject({ status: "done", completedAt: now.toISOString() });
    expect(done.logs.at(-1).action).toBe("完成任务");
  });
  it("rejects deleted tasks, invalid titles and unknown commands", () => {
    expect(() => applyStickyCommand(makeData(), { type: "complete-task", id: "missing" })).toThrow();
    expect(() => applyStickyCommand(makeData(), { type: "add-task", id: "task_a", title: " " })).toThrow();
    expect(() => applyStickyCommand(makeData(), { type: "add-task", id: "task_a", title: "a".repeat(501) })).toThrow();
    expect(() => applyStickyCommand(makeData(), { type: "add-task", id: "../bad", title: "a" })).toThrow();
    expect(() => applyStickyCommand(makeData(), { type: "update-task-status", id: "task_old", status: "unknown" })).toThrow();
    expect(() => applyStickyCommand(makeData(), { type: "save-data", data: {} })).toThrow();
  });
  it("writes an audit record without accepting sensitive log text from a window", () => {
    const next = applyStickyCommand(makeData(), { type: "vault-audit", id: "vault_1", action: "unlock", plaintext: "SECRET" }, now);
    expect(next.vaultItems[0].lastViewedAt).toBe(now.toISOString());
    expect(next.logs[0].action).toBe("查看安全速记");
    expect(JSON.stringify(next.logs)).not.toContain("SECRET");
    expect(() => applyStickyCommand(next, { type: "vault-audit", id: "vault_1", action: "SECRET" })).toThrow();
  });
  it("retries a failed save with the same command id without duplicating the optimistic task", async () => {
    let attempts = 0;
    let stored = makeData();
    const session = createDataSession({ load: async () => ({ data: stored, revision: 0 }),
      save: async (data) => {
        attempts += 1;
        if (attempts === 1) throw new Error("disk temporarily unavailable");
        stored = data; return { data, revision: 0 };
      }, display() {}, isSame: (a, b) => a === b });
    await session.refresh();
    const command = { type: "add-task", id: "task_retry", title: "重试任务" };
    await expect(session.edit((current) => applyStickyCommand(current, command, now))).rejects.toThrow("disk");
    await session.edit((current) => applyStickyCommand(current, command, now));
    expect(attempts).toBe(2);
    expect(stored.tasks.filter((task) => task.id === "task_retry")).toHaveLength(1);
    expect(stored.logs.filter((log) => log.taskId === "task_retry")).toHaveLength(1);
    session.close();
  });
  it("routes concurrent sticky and main-window edits through one session without losing either", async () => {
    let stored = makeData();
    const session = createDataSession({ load: async () => ({ data: stored, revision: 0 }),
      save: async (data) => { stored = data; return { data, revision: 0 }; }, display() {}, isSame: (a, b) => a === b });
    await session.refresh();
    const add = session.edit((current) => applyStickyCommand(current, { type: "add-task", id: "task_new", title: "便签新增" }, now));
    const edit = session.edit((current) => ({ ...current, tasks: current.tasks.map((task) =>
      task.id === "task_old" ? { ...task, title: "主窗口修改" } : task) }));
    const complete = session.edit((current) => applyStickyCommand(current, { type: "complete-task", id: "task_old" }, now));
    await Promise.all([add, edit, complete]);
    expect(stored.tasks).toHaveLength(2);
    expect(stored.tasks.find((task) => task.id === "task_old")).toMatchObject({ title: "主窗口修改", status: "done" });
    expect(stored.tasks.find((task) => task.id === "task_new").title).toBe("便签新增");
    session.close();
  });
});
