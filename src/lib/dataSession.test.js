import { describe, expect, it, vi } from "vitest";
import { createDataSession } from "./dataSession.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function setup() {
  const load = vi.fn().mockResolvedValue({ data: { tasks: [] }, revision: 1 });
  const save = vi.fn(async (data, revision) => ({ data, revision: revision + 1 }));
  const session = createDataSession({ load, save, display: vi.fn(), isSame: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  await session.refresh();
  return { session, load, save };
}

describe("persist before reloading the page", () => {
  it("can edit a cached snapshot while the fresh read is still in flight", async () => {
    const freshRead = deferred();
    const load = vi.fn().mockReturnValue(freshRead.promise);
    const save = vi.fn().mockResolvedValue({
      data: { tasks: [{ id: "cached", title: "edited" }] },
      revision: 3,
    });
    const session = createDataSession({
      load,
      save,
      initial: { data: { tasks: [{ id: "cached", title: "old" }] }, revision: 2 },
      display: vi.fn(),
      isSame: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    });

    const refresh = session.refresh();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    const edit = session.edit({ tasks: [{ id: "cached", title: "edited" }] });
    freshRead.resolve({ data: { tasks: [{ id: "cached", title: "fresh" }] }, revision: 3 });
    await Promise.all([refresh, edit]);
    expect(save).toHaveBeenCalledWith({ tasks: [{ id: "cached", title: "edited" }] }, 2);
  });

  it("does not require another cloud read or write when the snapshot is saved", async () => {
    const { session, load, save } = await setup();
    await session.persist();
    expect(load).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it("waits for an in-flight write and a newer edit before allowing reload", async () => {
    const { session, save } = await setup();
    const first = { tasks: [{ id: "task", title: "first" }] };
    const latest = { tasks: [{ id: "task", title: "latest" }] };
    const firstWrite = deferred();
    const latestWrite = deferred();
    save.mockImplementationOnce(() => firstWrite.promise).mockImplementationOnce(() => latestWrite.promise);
    const edit1 = session.edit(first);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const onReady = vi.fn();
    const persist = session.persist().then(onReady);
    const edit2 = session.edit(latest);
    firstWrite.resolve({ data: first, revision: 2 });
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(onReady).not.toHaveBeenCalled();
    expect(save).toHaveBeenLastCalledWith(latest, 2);
    latestWrite.resolve({ data: latest, revision: 3 });
    await Promise.all([edit1, edit2, persist]);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("reports a failed save and keeps the snapshot available for retry", async () => {
    const { session, save } = await setup();
    const edited = { tasks: [{ id: "task", title: "keep me" }] };
    save.mockRejectedValueOnce(new Error("磁盘写入失败")).mockRejectedValueOnce(new Error("磁盘写入失败"));
    await expect(session.edit(edited)).rejects.toThrow("磁盘写入失败");
    await expect(session.persist()).rejects.toThrow("磁盘写入失败");
    await session.persist();
    expect(save).toHaveBeenLastCalledWith(edited, 1);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("allows reload once an offline edit has been saved locally", async () => {
    const { session, save } = await setup();
    const edited = { tasks: [{ id: "task" }] };
    const write = deferred();
    save.mockImplementationOnce(() => write.promise);
    const edit = session.edit(edited);
    const persist = session.persist();
    write.resolve({ data: edited, revision: 1, pending: true });
    await Promise.all([edit, persist]);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("rejects when the account session closes while waiting for a save", async () => {
    const { session, save } = await setup();
    const write = deferred();
    save.mockImplementationOnce(() => write.promise);
    const edit = session.edit({ tasks: [{ id: "task" }] });
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const persist = session.persist();
    session.close();
    const rejected = expect(persist).rejects.toThrow("数据会话已关闭");
    write.resolve({ data: { tasks: [] }, revision: 2 });
    await Promise.all([edit, rejected]);
  });
});
