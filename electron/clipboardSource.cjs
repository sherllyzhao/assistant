const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");

// One hidden helper per enabled session. Only sequence numbers and owner categories
// cross this pipe; neither the clipboard contents nor the foreground window are used.
const OWNER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class ClipboardOwner {
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    public static string Category() {
        uint pid;
        IntPtr window = GetClipboardOwner();
        if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out pid) == 0) return "unknown";
        using (var process = Process.GetProcessById((int)pid)) {
            switch (process.ProcessName.ToLowerInvariant()) {
                case "wxwork": return "wecom";
                case "weixin": case "wechat": return "wechat";
                default: return "other";
            }
        }
    }
}
"@
while ($null -ne ($request = [Console]::ReadLine())) {
    $category = 'unknown'
    if ($request -eq 'owner') {
        try { $category = [ClipboardOwner]::Category() } catch {}
    }
    [Console]::WriteLine(('{0}:{1}' -f [ClipboardOwner]::GetClipboardSequenceNumber(), $category))
}`;

function createClipboardSource({ platform = process.platform, launch = spawn } = {}) {
  const unavailable = { read: async () => null, dispose() {} };
  if (platform !== "win32") return unavailable;

  let child;
  try {
    const shell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    child = launch(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", OWNER_SCRIPT], {
      windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    return unavailable;
  }

  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let pending;
  let timeout = 10000; // Cold PowerShell startup and Add-Type can take several seconds.
  let closed = false;
  function dispose() {
    if (closed) return;
    closed = true;
    pending?.(null);
    lines.close();
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
  for (const stream of [child, child.stdin, child.stdout, lines]) stream.on("error", dispose);
  child.once("exit", dispose);
  lines.on("line", (line) => {
    const match = /^(\d+):(wecom|wechat|other|unknown)$/.exec(line);
    if (!pending || !match) return dispose();
    timeout = 1000;
    pending({ sequence: Number(match[1]), origin: match[2] });
  });

  function read(withOwner = false) {
    if (closed || pending) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(dispose, timeout);
      pending = (result) => {
        clearTimeout(timer);
        pending = null;
        resolve(result);
      };
      child.stdin.write(withOwner ? "owner\n" : "sequence\n");
    });
  }
  return { read, dispose };
}

// Bracket the Electron read with the Windows sequence number. A change in
// between means that the owner may no longer describe the text we just read.
function startClipboardMonitor({ interval, readSnapshot, isSuppressed, onCapture, source = createClipboardSource() }) {
  let closed = false;
  let busy = false;
  let lastSignature;
  let needsBaseline = true;
  try {
    lastSignature = readSnapshot()?.signature;
    needsBaseline = false;
  } catch {
    // If Windows is busy, use the first successful poll as the initial baseline.
  }
  let lastSequence;
  let lastOrigin;

  async function poll() {
    if (closed || busy) return;
    busy = true;
    try {
      const startedAt = Date.now();
      const before = await source.read();
      if (closed || (before?.sequence && before.sequence === lastSequence)) return;
      const snapshot = readSnapshot();
      if (!snapshot) {
        needsBaseline = false;
        return;
      }
      const after = before?.sequence ? await source.read(true) : null;
      if (closed || (after && before.sequence !== after.sequence)) return;

      const origin = after?.origin ?? "unknown";
      // Re-evaluate identical text copied from an editor and then from chat.
      // Never replay the initial clipboard or a suppressed copy on startup.
      const switchedToChat = (origin === "wecom" || origin === "wechat") && lastOrigin && lastOrigin !== origin;
      const changed = !needsBaseline && (snapshot.signature !== lastSignature || switchedToChat);
      needsBaseline = false;
      lastSignature = snapshot.signature;
      lastSequence = after?.sequence;
      lastOrigin = origin;
      if (changed && !isSuppressed(startedAt)) onCapture(snapshot, origin);
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(() => {
    poll().catch(() => console.warn("Clipboard poll failed; retrying on the next tick."));
  }, interval);
  return () => {
    closed = true;
    clearInterval(timer);
    source.dispose();
  };
}

module.exports = { createClipboardSource, startClipboardMonitor };
