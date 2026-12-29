import { mergeSyncData } from "./syncModel.js";

// Each account view owns the revision that its editable snapshot was read from.
export function createDataSession({ load, save, display, isSame, initial }) {
  let current = initial?.data;
  let revision = initial?.revision;
  let dirty = false;
  let closed = false;
  let queue = Promise.resolve();
  let refreshRequest;

  function enqueue(operation) {
    const request = queue.then(() => closed ? undefined : operation());
    queue = request.catch(() => {});
    return request;
  }

  async function flush() {
    if (!dirty) return;
    const sent = current;
    const result = await save(sent, revision);
    if (closed) return;
    revision = result.revision;
    if (current === sent) {
      dirty = false;
      if (!isSame(sent, result.data)) {
        current = result.data;
        display(current);
      }
    } else if (!isSame(sent, result.data)) {
      current = mergeSyncData(result.data, current);
      display(current);
    }
    return result;
  }

  function refresh() {
    if (refreshRequest) return refreshRequest;
    refreshRequest = enqueue(async () => {
      if (dirty) return flush();
      const before = current;
      const snapshot = await load({ allowFallback: current === undefined });
      // An edit during GET keeps its original base revision for conflict detection.
      if (closed || dirty || current !== before) return;
      if (snapshot.revision < revision) throw new Error("云端返回了较旧的数据版本，请稍后重试");
      revision = snapshot.revision;
      if (!current || !isSame(current, snapshot.data)) {
        current = snapshot.data;
        display(current);
      }
      return snapshot;
    }).finally(() => { refreshRequest = undefined; });
    return refreshRequest;
  }

  function edit(update) {
    if (closed || current === undefined) return Promise.reject(new Error("请先加载账号数据再保存"));
    const next = typeof update === "function" ? update(current) : update;
    if (next === current) return Promise.resolve();
    current = next;
    dirty = true;
    display(next);
    return enqueue(flush);
  }

  // Wait for queued writes and retry any snapshot left dirty by a failed save.
  // Unlike refresh(), this does not fetch cloud data when nothing needs saving.
  async function persist() {
    do {
      if (closed) throw new Error("数据会话已关闭，请稍后重试刷新页面");
      await enqueue(flush);
      if (closed) throw new Error("数据会话已关闭，请稍后重试刷新页面");
    } while (dirty);
  }

  return { edit, refresh, persist, close() { closed = true; } };
}
