import { normalizeReminderDefinitions } from "./syncModel.js";

const browserReminderStorageKey = "sherlly-assistant:browser-reminders:v1";
const legacyReminderTimestamp = new Date(0).toISOString();
let browserSchedulerStarted = false;

function readBrowserRuntimeReminders() {
  try {
    const value = JSON.parse(window.localStorage.getItem(browserReminderStorageKey) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeBrowserRuntimeReminders(reminders) {
  window.localStorage.setItem(browserReminderStorageKey, JSON.stringify(reminders));
  return reminders;
}

function withLegacyTimestamps(reminders) {
  return normalizeReminderDefinitions((Array.isArray(reminders) ? reminders : []).map((reminder) => ({
    ...reminder,
    createdAt: reminder?.createdAt || legacyReminderTimestamp,
    updatedAt: reminder?.updatedAt || reminder?.createdAt || legacyReminderTimestamp,
  })));
}

export async function loadLegacyReminderDefinitions(electronApi = window.sherlly) {
  const reminders = electronApi?.listReminders
    ? await electronApi.listReminders()
    : readBrowserRuntimeReminders();
  return withLegacyTimestamps(reminders);
}

function getBrowserOccurrenceKey(reminder, now) {
  const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  return `${reminder.id}:${date}:${reminder.time}:${[...(reminder.days || [])].sort((a, b) => a - b).join(",")}`;
}

function checkBrowserReminders() {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  let changed = false;
  const reminders = readBrowserRuntimeReminders().map((reminder) => {
    let next = reminder;
    let due = false;
    if (reminder.enabled === true && reminder.time === time && reminder.days.includes(now.getDay())) {
      const occurrence = getBrowserOccurrenceKey(reminder, now);
      if (reminder.lastOccurrence !== occurrence) {
        due = true;
        next = { ...reminder, lastOccurrence: occurrence };
        if (reminder.repeatEnabled && reminder.repeatMinutes >= 1 && reminder.repeatMinutes <= 60) {
          next.repeatUntil = now.getTime() + reminder.repeatMinutes * 60000;
          next.nextRepeatAt = now.getTime() + 60000;
        }
      }
    }
    if (!due && reminder.enabled && reminder.repeatEnabled && reminder.nextRepeatAt
      && now.getTime() >= reminder.nextRepeatAt && reminder.nextRepeatAt <= reminder.repeatUntil && now.getTime() < reminder.repeatUntil + 15000) {
      due = true;
      next = { ...reminder, nextRepeatAt: reminder.nextRepeatAt + (Math.floor((now.getTime() - reminder.nextRepeatAt) / 60000) + 1) * 60000 };
    }
    if (due) {
      changed = true;
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("Sherlly 每日提醒", { body: reminder.title });
      }
    }
    return next;
  });

  if (changed) {
    writeBrowserRuntimeReminders(reminders);
  }
}

function startBrowserReminderScheduler() {
  if (browserSchedulerStarted) {
    return;
  }

  browserSchedulerStarted = true;
  checkBrowserReminders();
  window.setInterval(checkBrowserReminders, 15000);
}

function createBrowserReminderRuntime() {
  startBrowserReminderScheduler();

  return {
    async syncReminders(reminders) {
      const currentById = new Map(readBrowserRuntimeReminders().map((reminder) => [reminder.id, reminder]));
      const next = normalizeReminderDefinitions(reminders).map((reminder) => {
        const current = currentById.get(reminder.id);
        const sameSchedule = current?.enabled && reminder.enabled && current.time === reminder.time
          && JSON.stringify(current.days) === JSON.stringify(reminder.days)
          && current.repeatEnabled === reminder.repeatEnabled && current.repeatMinutes === reminder.repeatMinutes;
        return {
          ...reminder,
          ...(current?.lastOccurrence ? { lastOccurrence: current.lastOccurrence } : {}),
          ...(sameSchedule && current.repeatUntil && current.nextRepeatAt
            ? { repeatUntil: current.repeatUntil, nextRepeatAt: current.nextRepeatAt } : {}),
        };
      });
      writeBrowserRuntimeReminders(next);
      return reminders;
    },
    async requestPermission() {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
    },
  };
}

function createLegacyElectronReminderRuntime(electronApi) {
  return {
    async syncReminders(reminders) {
      const normalized = normalizeReminderDefinitions(reminders);
      const current = await electronApi.listReminders();
      const nextIds = new Set(normalized.map((reminder) => reminder.id));

      for (const reminder of normalized) {
        await electronApi.saveReminder(reminder);
      }

      for (const reminder of current) {
        if (!nextIds.has(reminder.id)) {
          await electronApi.deleteReminder(reminder.id);
        }
      }

      return normalized;
    },
    async requestPermission() {},
  };
}

export function getReminderRuntime(electronApi) {
  const runtime = electronApi?.syncReminders
    ? {
      syncReminders: (reminders) => electronApi.syncReminders(normalizeReminderDefinitions(reminders)),
      requestPermission: async () => {},
    }
    : electronApi?.listReminders && electronApi?.saveReminder && electronApi?.deleteReminder
      ? createLegacyElectronReminderRuntime(electronApi)
      : createBrowserReminderRuntime();
  let syncQueue = Promise.resolve();

  return {
    requestPermission: runtime.requestPermission,
    syncReminders(reminders) {
      const syncOperation = syncQueue
        .catch(() => {})
        .then(() => runtime.syncReminders(reminders));
      syncQueue = syncOperation.catch(() => {});
      return syncOperation;
    },
  };
}
