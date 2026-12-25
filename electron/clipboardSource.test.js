import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClipboardSource, startClipboardMonitor } from "./clipboardSource.cjs";

const interval = 1500;
const tick = () => vi.advanceTimersByTimeAsync(interval);
afterEach(() => vi.useRealTimers());

function monitor() {
  vi.useFakeTimers();
  const state = { sequence: 1, origin: "other", signature: "initial", suppressedUntil: 0 };
  const source = {
    read: vi.fn(async (owner) => ({ sequence: state.sequence, origin: owner ? state.origin : "unknown" })),
    dispose: vi.fn(),
  };
  const onCapture = vi.fn();
  const readSnapshot = vi.fn(() => ({ signature: state.signature }));
  const stop = startClipboardMonitor({
    interval, readSnapshot, source, onCapture, isSuppressed: (start) => start < state.suppressedUntil,
  });
  function copy(signature, origin) {
    Object.assign(state, { signature, origin, sequence: state.sequence + 1 });
  }
  return { state, copy, source, readSnapshot, onCapture, stop };
}

describe("clipboard origin monitor", () => {
  it("ignores initial content and unchanged polls, but rechecks an IDE copy repeated in chat", async () => {
    const { copy, onCapture, readSnapshot, stop } = monitor();
    await tick();
    await tick();
    expect(onCapture).not.toHaveBeenCalled();
    expect(readSnapshot).toHaveBeenCalledTimes(2);
    copy("same", "other");
    await tick();
    copy("same", "wecom");
    await tick();
    copy("same", "wecom");
    await tick();
    expect(onCapture.mock.calls.map(([, origin]) => origin)).toEqual(["other", "wecom"]);
    stop();
  });

  it("drops a mixed snapshot if the sequence changes while reading", async () => {
    const { copy, readSnapshot, onCapture, stop } = monitor();
    copy("editor", "other");
    readSnapshot.mockImplementationOnce(() => {
      copy("new", "wechat");
      return { signature: "editor" };
    });
    await tick();
    expect(onCapture).not.toHaveBeenCalled();
    await tick();
    expect(onCapture).toHaveBeenCalledExactlyOnceWith({ signature: "new" }, "wechat");
    stop();
  });

  it("never guesses the owner when the helper fails or Windows returns sequence zero", async () => {
    const { state, source, copy, onCapture, stop } = monitor();
    copy("first", "wechat");
    state.sequence = 0;
    await tick();
    copy("second", "wecom");
    source.read.mockResolvedValue(null);
    await tick();
    await tick();
    expect(onCapture.mock.calls.map(([, origin]) => origin)).toEqual(["unknown", "unknown"]);
    stop();
  });

  it("does not replay a suppressed copy when a slow owner check outlasts suppression", async () => {
    const { state, source, copy, onCapture, stop } = monitor();
    copy("suppressed", "wechat");
    state.suppressedUntil = Date.now() + 3000;
    let finish;
    source.read.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await tick();
    await tick();
    expect(source.read).toHaveBeenCalledOnce();
    finish({ sequence: state.sequence });
    await tick();
    expect(onCapture).not.toHaveBeenCalled();
    copy("next", "wechat");
    await tick();
    expect(onCapture).toHaveBeenCalledExactlyOnceWith({ signature: "next" }, "wechat");
    stop();
  });

  it("cancels in-flight capture and disposes the helper when disabled", async () => {
    const { source, copy, onCapture, stop } = monitor();
    copy("new", "wecom");
    let finish;
    source.read.mockResolvedValueOnce({ sequence: 2 })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await tick();
    stop();
    finish({ sequence: 2, origin: "wecom" });
    await tick();
    expect(onCapture).not.toHaveBeenCalled();
    expect(source.dispose).toHaveBeenCalledOnce();
    expect(source.read).toHaveBeenCalledTimes(2);
  });
});

describe("Windows owner helper", () => {
  it("reuses a hidden process, requests metadata only and fails closed on invalid replies", async () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), exitCode: null, kill: vi.fn(),
    });
    const writes = vi.spyOn(child.stdin, "write");
    const launch = vi.fn(() => child);
    const source = createClipboardSource({ platform: "win32", launch });
    const before = source.read();
    child.stdout.write("12:unknown\r\n");
    expect(await before).toEqual({ sequence: 12, origin: "unknown" });
    const after = source.read(true);
    child.stdout.write("12:wecom\r\n");
    expect(await after).toEqual({ sequence: 12, origin: "wecom" });
    expect(writes.mock.calls).toEqual([["sequence\n"], ["owner\n"]]);
    expect(launch).toHaveBeenCalledOnce();
    expect(launch.mock.calls[0][2].windowsHide).toBe(true);
    const invalid = source.read(true);
    child.stdout.write("bad response\n");
    expect(await invalid).toBeNull();
    expect(await source.read()).toBeNull();
    expect(child.kill).toHaveBeenCalledOnce();
  });

  it("does not start a helper on unsupported platforms", async () => {
    const launch = vi.fn();
    const source = createClipboardSource({ platform: "linux", launch });
    expect(await source.read()).toBeNull();
    expect(launch).not.toHaveBeenCalled();
  });
});
