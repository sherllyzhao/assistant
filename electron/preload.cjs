const { contextBridge, ipcRenderer } = require("electron");

const mainApi = {
  loadData: () => ipcRenderer.invoke("sherlly:load-data"),
  saveData: (data) => ipcRenderer.invoke("sherlly:save-data", data),
  listReminders: () => ipcRenderer.invoke("sherlly:list-reminders"),
  saveReminder: (draft) => ipcRenderer.invoke("sherlly:save-reminder", draft),
  deleteReminder: (id) => ipcRenderer.invoke("sherlly:delete-reminder", id),
  syncReminders: (reminders) => ipcRenderer.invoke("sherlly:sync-reminders", reminders),
  punchReminders: (action, draft) => ipcRenderer.invoke("sherlly:punch-reminders", action, draft),
  getDeviceKey: () => ipcRenderer.invoke("sherlly:get-device-key"),
  getShortcutStatus: () => ipcRenderer.invoke("sherlly:get-shortcut-status"),
  notify: (payload) => ipcRenderer.invoke("sherlly:notify", payload),
  launchAction: (action) => ipcRenderer.invoke("sherlly:launch-action", action),
  selectAttachments: () => ipcRenderer.invoke("sherlly:select-attachments"),
  getAttachmentPreview: (attachment) => ipcRenderer.invoke("sherlly:get-attachment-preview", attachment),
  openAttachment: (filePath) => ipcRenderer.invoke("sherlly:open-attachment", filePath),
  getUpdateStatus: () => ipcRenderer.invoke("sherlly:get-update-status"),
  checkForUpdates: () => ipcRenderer.invoke("sherlly:check-for-updates"),
  downloadUpdate: () => ipcRenderer.invoke("sherlly:download-update"),
  installUpdate: () => ipcRenderer.invoke("sherlly:install-update"),
  setClipboardCapture: (enabled) => ipcRenderer.invoke("sherlly:set-clipboard-capture", enabled),
  suppressClipboardCapture: () => ipcRenderer.invoke("sherlly:suppress-clipboard-capture"),
  onClipboardCaptured: (callback) => {
    if (typeof callback !== "function") {
      return () => {};
    }

    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("sherlly:clipboard-captured", listener);
    return () => ipcRenderer.removeListener("sherlly:clipboard-captured", listener);
  },
  onUpdateStatus: (callback) => {
    if (typeof callback !== "function") {
      return () => {};
    }

    const listener = (_event, status) => callback(status);
    ipcRenderer.on("sherlly:update-status", listener);
    return () => ipcRenderer.removeListener("sherlly:update-status", listener);
  },
  onQuickCapture: (callback) => {
    if (typeof callback !== "function") {
      return () => {};
    }

    const listener = () => callback();
    ipcRenderer.on("sherlly:quick-capture", listener);
    return () => ipcRenderer.removeListener("sherlly:quick-capture", listener);
  },
};

const argument = process.argv.find((value) => value.startsWith("--sherlly-window="));
const requestedKind = argument?.split("=")[1];
const windowType = ["tasks", "vault", "reminder"].includes(requestedKind) ? requestedKind : "main";
const subscribe = (channel, callback) => {
  if (typeof callback !== "function") return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
const desktopApi = {
  windowType,
  showSticky: (kind) => ipcRenderer.invoke("sherlly:sticky-show", kind),
  openMainWindow: (target) => ipcRenderer.invoke("sherlly:desktop-open-main", target),
  getStickyState: () => ipcRenderer.invoke("sherlly:sticky-state"),
  hideSticky: () => ipcRenderer.invoke("sherlly:sticky-hide"),
  toggleStickyPin: () => ipcRenderer.invoke("sherlly:sticky-pin"),
  setStickyDisplay: (display) => ipcRenderer.invoke("sherlly:sticky-display", display),
  holdStickyDisplay: (held) => ipcRenderer.invoke("sherlly:sticky-hold", held),
  stickyCommand: (scope, command) => ipcRenderer.invoke("sherlly:sticky-command", { scope, command }),
  suppressClipboardCapture: mainApi.suppressClipboardCapture,
  scheduleSecretClipboardClear: () => ipcRenderer.invoke("sherlly:expire-secret-clipboard"),
  onStickySnapshot: (callback) => subscribe("sherlly:sticky-snapshot", callback),
  onWindowHidden: (callback) => subscribe("sherlly:window-hidden", callback),
};
const reminderPopupApi = {
  closeReminderPopup: () => ipcRenderer.invoke("sherlly:close-reminder-popup"),
};
contextBridge.exposeInMainWorld("sherlly", {
  ...(windowType === "main" ? {
    ...mainApi,
    publishStickySnapshot: (snapshot) => ipcRenderer.invoke("sherlly:sticky-publish", snapshot),
    replyStickyCommand: (reply) => ipcRenderer.invoke("sherlly:sticky-reply", reply),
    onStickyCommand: (callback) => subscribe("sherlly:sticky-owner-command", callback),
    onDesktopNavigate: (callback) => subscribe("sherlly:desktop-navigate", callback),
  } : {}),
  ...(windowType === "reminder" ? reminderPopupApi : {}),
  ...desktopApi,
});
