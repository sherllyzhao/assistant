import * as Notifications from "expo-notifications";
import { buildTaskReminderSchedule, getTaskNotificationPrefix } from "./reminderSchedule.js";
import { getBeijingCalendar } from "./punchReminders.js";
import { isChinaHolidayDate } from "./chinaHolidays.js";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function requestNotificationPermission() {
  const current = await Notifications.getPermissionsAsync();

  if (current.granted) {
    return current;
  }

  return Notifications.requestPermissionsAsync();
}

export async function configureNotificationChannel() {
  await Notifications.setNotificationChannelAsync("sherlly-tasks", {
    name: "Sherlly 任务提醒",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    sound: "default",
  });
}

async function cancelTaskNotifications(taskId) {
  const prefix = getTaskNotificationPrefix(taskId);
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();

  await Promise.all(
    scheduled
      .filter((item) => item.identifier.startsWith(prefix))
      .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
  );
}

export async function scheduleTaskNotifications(task, now = new Date()) {
  await cancelTaskNotifications(task.id);
  const permission = await requestNotificationPermission();

  if (!permission.granted) {
    return [];
  }

  const schedule = buildTaskReminderSchedule(task, { now });
  const identifiers = [];

  for (const reminder of schedule) {
    const identifier = await Notifications.scheduleNotificationAsync({
      identifier: reminder.id,
      content: {
        title: reminder.title,
        body: reminder.body,
        sound: "default",
        data: { taskId: reminder.taskId },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: reminder.date,
        channelId: "sherlly-tasks",
      },
    });
    identifiers.push(identifier);
  }

  return identifiers;
}

const punchNotificationPrefix = "sherlly-punch:";
const BEIJING_OFFSET_MS = 8 * 3600_000;

async function cancelNotificationsByPrefix(prefix) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((item) => item.identifier.startsWith(prefix))
      .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
  );
}

export async function schedulePunchNotifications(settings, now = new Date()) {
  await cancelNotificationsByPrefix(punchNotificationPrefix);
  if (!settings?.enabled) return [];
  const permission = await requestNotificationPermission();
  if (!permission.granted) return [];

  const identifiers = [];
  const base = new Date(now);
  const beijingBase = new Date(base.getTime() + BEIJING_OFFSET_MS);
  for (let offset = 0; offset < 8; offset += 1) {
    const date = new Date(Date.UTC(beijingBase.getUTCFullYear(), beijingBase.getUTCMonth(), beijingBase.getUTCDate() + offset));
    const dateKey = date.toISOString().slice(0, 10);
    if (!settings.days.includes(date.getUTCDay()) || isChinaHolidayDate(dateKey)) continue;
    for (const time of settings.times) {
      const [hours, minutes] = time.split(":").map(Number);
      const triggerDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hours, minutes) - BEIJING_OFFSET_MS);
      if (triggerDate <= base) continue;
      const identifier = `${punchNotificationPrefix}${triggerDate.getTime()}`;
      identifiers.push(await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: "Sherlly 智能打卡",
          body: "到时间了，请打开 Sherlly 核验今日打卡状态。",
          sound: "default",
          data: { type: "punch-reminder", date: getBeijingCalendar(triggerDate.getTime()).date },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
          channelId: "sherlly-tasks",
        },
      }));
    }
  }
  return identifiers;
}

export async function cancelPunchNotifications() {
  return cancelNotificationsByPrefix(punchNotificationPrefix);
}

export { cancelTaskNotifications };
