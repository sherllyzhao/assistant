import { afterEach, describe, expect, it, vi } from "vitest";
import { createSecretClipboardGuard } from "./secretClipboard.cjs";
afterEach(() => vi.useRealTimers());
function setup() {
  vi.useFakeTimers();
  let text = "secret";
  const suppress = vi.fn();
  const clipboard = { readText: () => text, clear: vi.fn(() => { text = ""; }) };
  return { guard: createSecretClipboardGuard({ clipboard, suppress }), clipboard, suppress, write: (value) => { text = value; } };
}
describe("secret clipboard expiry", () => {
  it("clears the copied value after 30 seconds while suppressing capture", () => {
    const { guard, clipboard, suppress } = setup(); guard.schedule();
    vi.advanceTimersByTime(29999); expect(clipboard.clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(clipboard.clear).toHaveBeenCalledOnce(); expect(suppress).toHaveBeenCalledOnce();
  });
  it("never clears another value copied after the secret", () => {
    const { guard, clipboard, write } = setup(); guard.schedule(); write("unrelated");
    vi.advanceTimersByTime(30000); expect(clipboard.clear).not.toHaveBeenCalled();
  });
  it("starts a fresh 30-second interval when copying a secret again", () => {
    const { guard, clipboard } = setup(); guard.schedule(); vi.advanceTimersByTime(20000); guard.schedule();
    vi.advanceTimersByTime(10000); expect(clipboard.clear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20000); expect(clipboard.clear).toHaveBeenCalledOnce();
  });
  it("cancels outstanding cleanup on shutdown", () => {
    const { guard, clipboard } = setup(); guard.schedule(); guard.dispose(); vi.advanceTimersByTime(30000);
    expect(clipboard.clear).not.toHaveBeenCalled();
  });
});
