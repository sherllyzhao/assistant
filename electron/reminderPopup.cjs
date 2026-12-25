function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function createReminderPopup({ BrowserWindow, screen, preload }) {
  let popup = null;

  function close() {
    if (popup && !popup.isDestroyed()) popup.close();
  }

  function show(reminder) {
    close();
    const area = screen.getPrimaryDisplay().workArea;
    const width = 460;
    const height = 250;
    const title = escapeHtml(reminder?.title || "每日提醒");
    const body = escapeHtml(reminder?.body || reminder?.title || "你有一条待处理提醒");
    const time = escapeHtml(reminder?.time || new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }));
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sherlly 提醒</title><style>
      :root{font-family:"Microsoft YaHei",system-ui,sans-serif;color:#202124;background:#fff}*{box-sizing:border-box}body{margin:0;background:linear-gradient(135deg,#eef2ff,#fff);height:100vh;display:grid;place-items:center}.card{width:100%;height:100%;padding:28px 30px 24px;border:1px solid #c7d2fe;border-top:6px solid #4f46e5;border-radius:18px;box-shadow:0 18px 50px rgba(31,41,55,.28);background:rgba(255,255,255,.97)}.eyebrow{margin:0 0 8px;color:#4f46e5;font-size:13px;font-weight:700;letter-spacing:.08em}.title{margin:0;font-size:24px;line-height:1.25}.body{margin:16px 0 8px;font-size:18px;line-height:1.5}.time{margin:0;color:#6b7280;font-size:13px}.actions{display:flex;justify-content:flex-end;margin-top:24px}.button{border:0;border-radius:10px;padding:11px 24px;background:#4f46e5;color:#fff;font-size:15px;font-weight:700;cursor:pointer}.button:hover{background:#4338ca}</style></head><body><main class="card" role="dialog" aria-modal="true" aria-labelledby="title"><p class="eyebrow">SHERLLY 提醒</p><h1 id="title" class="title">${title}</h1><p class="body">${body}</p><p class="time">${time}</p><div class="actions"><button class="button" id="close">知道了</button></div></main><script>document.getElementById('close').addEventListener('click',()=>window.sherlly.closeReminderPopup());document.addEventListener('keydown',e=>{if(e.key==='Escape')window.sherlly.closeReminderPopup()});</script></body></html>`;
    const win = new BrowserWindow({
      width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2),
      title: "Sherlly 提醒", frame: false, resizable: false, minimizable: false, maximizable: false,
      alwaysOnTop: true, skipTaskbar: false, show: false, backgroundColor: "#ffffff",
      webPreferences: {
        preload, contextIsolation: true, nodeIntegration: false,
        additionalArguments: ["--sherlly-window=reminder"],
      },
    });
    popup = win;
    win.setAlwaysOnTop(true, "floating");
    win.once("ready-to-show", () => { if (!win.isDestroyed()) { win.show(); win.focus(); } });
    win.on("closed", () => { if (popup === win) popup = null; });
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return win;
  }

  function owns(sender) {
    return Boolean(popup && !popup.isDestroyed() && popup.webContents === sender);
  }

  return { show, close, owns, get window() { return popup; } };
}

module.exports = { createReminderPopup, escapeHtml };
