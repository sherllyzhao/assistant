import {
  createLog, createTask, emptyTaskDraft, isActiveTask, normalizeVaultItem, taskStatuses,
} from "./domain.js";

// Only this projection crosses windows. Never include settings, tokens, passwords or unlocked values.
export function createStickySnapshot(data, { ready, scope, message = "" }) {
  return {
    ready: Boolean(ready),
    scope: ready ? scope : null,
    message,
    tasks: ready ? data.tasks.filter(isActiveTask).map(({ id, title, status, priority, dueAt, waitingFor }) =>
      ({ id, title, status, priority, dueAt, waitingFor })) : [],
    vaultItems: ready ? data.vaultItems.map(normalizeVaultItem) : [],
  };
}

// Apply operations to the owner's CURRENT session, never to a detached window's old snapshot.
export function applyStickyCommand(current, command, now = new Date()) {
  if (command?.type === "add-task") {
    const title = String(command.title || "").trim();
    const id = String(command.id || "");
    if (!title || title.length > 500 || !/^task_[\w-]{1,100}$/.test(id)) {
      throw new Error("请输入 1–500 字的任务标题");
    }
    // A fresh wrapper retries a previously failed save without creating the task twice.
    if (current.tasks.some((task) => task.id === id)) return { ...current };
    const task = { ...createTask({ ...emptyTaskDraft, title, source: "桌面便签" }, now), id };
    return { ...current, tasks: [task, ...current.tasks],
      logs: [...current.logs, createLog("创建任务", task, "桌面便签快速新增", now)] };
  }
  if (command?.type === "complete-task") {
    const task = current.tasks.find((item) => item.id === command.id);
    if (!task) throw new Error("任务已不存在，请刷新后重试");
    if (task.status === "done") return { ...current };
    if (!isActiveTask(task)) throw new Error("任务状态已改变，请在主窗口查看");
    const next = { ...task, status: "done", completedAt: now.toISOString(), updatedAt: now.toISOString() };
    return { ...current, tasks: current.tasks.map((item) => item.id === next.id ? next : item),
      logs: [...current.logs, createLog("完成任务", next, "桌面便签标记完成", now)] };
  }
  if (command?.type === "update-task-status") {
    const task = current.tasks.find((item) => item.id === command.id);
    const status = String(command.status || "");
    if (!task) throw new Error("任务已不存在，请刷新后重试");
    if (!taskStatuses.some((item) => item.value === status)) throw new Error("不支持的任务状态");
    if (task.status === status) return { ...current };
    const next = {
      ...task,
      status,
      completedAt: status === "done" ? task.completedAt || now.toISOString() : "",
      updatedAt: now.toISOString(),
    };
    const action = status === "done" ? "完成任务" : status === "cancelled" ? "删除任务" : "修改任务";
    return { ...current, tasks: current.tasks.map((item) => item.id === next.id ? next : item),
      logs: [...current.logs, createLog(action, next, `桌面便签将状态变更为${taskStatuses.find((item) => item.value === status).label}`, now)] };
  }
  if (command?.type === "vault-audit") {
    const item = current.vaultItems.find((entry) => entry.id === command.id);
    if (!item) throw new Error("安全速记已不存在");
    if (!["unlock", "copy"].includes(command.action)) throw new Error("不支持的速记操作");
    return { ...current,
      vaultItems: command.action === "unlock" ? current.vaultItems.map((entry) =>
        entry.id === item.id ? { ...entry, lastViewedAt: now.toISOString() } : entry) : current.vaultItems,
      logs: [...current.logs, createLog(command.action === "unlock" ? "查看安全速记" : "复制安全速记",
        item, "桌面便签操作，日志不记录敏感内容", now)] };
  }
  throw new Error("不支持的便签操作");
}
