const browserReminderStorageKey = "sherlly-assistant:browser-reminders:v1";
let browserSchedulerStarted = false;

function readBrowserReminders() {
  try {
    const value = JSON.parse(window.localStorage.getItem(browserReminderStorageKey) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeBrowserReminders(reminders) {
  window.localStorage.setItem(browserReminderStorageKey, JSON.stringify(reminders));
  return reminders;
}

function getBrowserOccurrenceKey(reminder, now) {
  const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  return `${reminder.id}:${date}:${reminder.time}:${[...(reminder.days || [])].sort((a, b) => a - b).join(",")}`;
}

function checkBrowserReminders() {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  let changed = false;
  const reminders = readBrowserReminders().map((reminder) => {
    if (reminder.enabled !== true || reminder.time !== time || !reminder.days.includes(now.getDay())) {
      return reminder;
    }

    const occurrence = getBrowserOccurrenceKey(reminder, now);
    if (reminder.lastOccurrence === occurrence) {
      return reminder;
    }

    changed = true;
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Sherlly 每日提醒", { body: reminder.title });
    }
    return { ...reminder, lastOccurrence: occurrence };
  });

  if (changed) writeBrowserReminders(reminders);
}

function startBrowserReminderScheduler() {
  if (browserSchedulerStarted) return;
  browserSchedulerStarted = true;
  checkBrowserReminders();
  window.setInterval(checkBrowserReminders, 15000);
}

function createBrowserReminderApi() {
  startBrowserReminderScheduler();

  return {
    async listReminders() {
      return readBrowserReminders();
    },
    async saveReminder(draft) {
      const reminders = readBrowserReminders();
      const item = {
        id: draft.id || crypto.randomUUID(),
        title: String(draft.title || "").trim(),
        time: String(draft.time || ""),
        days: [...new Set(draft.days || [])],
        enabled: draft.enabled === true,
        ...(draft.lastOccurrence ? { lastOccurrence: draft.lastOccurrence } : {}),
      };
      const next = reminders.some((reminder) => reminder.id === item.id)
        ? reminders.map((reminder) => reminder.id === item.id ? item : reminder)
        : [...reminders, item];
      writeBrowserReminders(next);
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      return next;
    },
    async deleteReminder(id) {
      const next = readBrowserReminders().filter((reminder) => reminder.id !== id);
      return writeBrowserReminders(next);
    },
  };
}

export function getReminderApi(electronApi) {
  return electronApi?.listReminders ? electronApi : createBrowserReminderApi();
}
