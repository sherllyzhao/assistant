const { createHash } = require("node:crypto");

// Keep only a fingerprint in the timer; never clear unrelated clipboard content.
function createSecretClipboardGuard({ clipboard, suppress, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer;
  const fingerprint = () => createHash("sha256").update(clipboard.readText()).digest("hex");
  return {
    schedule() {
      if (timer) clearTimer(timer);
      const copied = fingerprint();
      timer = setTimer(() => {
        timer = undefined;
        try {
          if (fingerprint() === copied) { suppress(); clipboard.clear(); }
        } catch (error) { console.error("Failed to expire secret clipboard:", error); }
      }, 30000);
      timer.unref?.();
      return true;
    },
    dispose() { if (timer) clearTimer(timer); timer = undefined; },
  };
}
module.exports = { createSecretClipboardGuard };
