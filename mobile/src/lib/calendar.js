import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Calendar from "expo-calendar";
import { getPriorityMeta } from "./shared.js";
import { getLocalCalendarDetails, isWritableCalendar } from "./calendarPolicy.js";

const EVENT_KEY_PREFIX = "sherlly.mobile.calendar-event:";
const CALENDAR_KEY = "sherlly.mobile.calendar-id";

function getEventKey(taskId) {
  return `${EVENT_KEY_PREFIX}${taskId}`;
}

function getEventDetails(task) {
  const start = new Date(task.reminderStartAt || task.dueAt);
  const end = task.reminderEndAt
    ? new Date(task.reminderEndAt)
    : new Date(start.getTime() + 30 * 60 * 1000);
  const reminderMinutes = getPriorityMeta(task.priority).reminderMinutes;

  return {
    title: task.title || "Sherlly 任务",
    notes: task.note || "由 Sherlly Assistant 创建",
    startDate: start,
    endDate: end,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    alarms: [{ relativeOffset: -reminderMinutes }],
  };
}

export async function requestCalendarPermission() {
  const current = await Calendar.getCalendarPermissions();

  if (current.granted) {
    return current;
  }

  return Calendar.requestCalendarPermissions();
}

async function getStoredCalendar() {
  const calendarId = await AsyncStorage.getItem(CALENDAR_KEY);
  if (!calendarId) return null;

  try {
    const calendar = await Calendar.ExpoCalendar.get(calendarId);
    return isWritableCalendar(calendar) ? calendar : null;
  } catch {
    await AsyncStorage.removeItem(CALENDAR_KEY);
    return null;
  }
}

async function createLocalCalendar() {
  const calendar = await Calendar.createCalendar(getLocalCalendarDetails({
    entityType: Calendar.EntityTypes.EVENT,
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));
  if (!isWritableCalendar(calendar)) {
    throw new Error("Sherlly 本地日历创建后不可写入");
  }
  await AsyncStorage.setItem(CALENDAR_KEY, calendar.id);
  return calendar;
}

export async function ensureWritableCalendar() {
  const stored = await getStoredCalendar();
  if (stored) return stored;

  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const writable = calendars.find(isWritableCalendar);

  if (writable) {
    await AsyncStorage.setItem(CALENDAR_KEY, writable.id);
    return writable;
  }

  try {
    return await createLocalCalendar();
  } catch (error) {
    throw new Error(`手机上没有可写入的日历，且无法创建 Sherlly 本地日历：${error.message}`);
  }
}

export async function addTaskToCalendar(task) {
  const start = new Date(task?.reminderStartAt || task?.dueAt || "");
  const end = task?.reminderEndAt ? new Date(task.reminderEndAt) : null;

  if (!Number.isFinite(start.getTime())) {
    throw new Error("请先给任务设置截止时间或提醒开始时间");
  }
  if (end && (!Number.isFinite(end.getTime()) || end.getTime() <= start.getTime())) {
    throw new Error("提醒结束时间必须晚于开始时间");
  }

  const permission = await requestCalendarPermission();

  if (!permission.granted) {
    throw new Error("请允许 Sherlly 访问手机日历");
  }

  const details = getEventDetails(task);
  const stored = await AsyncStorage.getItem(getEventKey(task.id));
  let eventId = "";

  if (stored) {
    try {
      const mapping = JSON.parse(stored);
      const storedEventId = mapping.eventId || "";
      if (storedEventId) {
        const event = await Calendar.ExpoCalendarEvent.get(storedEventId);
        await event.update(details);
        eventId = storedEventId;
      }
    } catch {
      // 已映射的事件可能被用户在系统日历中删除，改为重新创建。
      eventId = "";
    }
  }

  if (!eventId) {
    const calendar = await ensureWritableCalendar();
    const event = await calendar.createEvent(details);
    eventId = event.id;
    await AsyncStorage.setItem(getEventKey(task.id), JSON.stringify({
      eventId,
      calendarId: calendar.id,
    }));
  }

  return eventId;
}

export async function removeTaskFromCalendar(taskId) {
  const stored = await AsyncStorage.getItem(getEventKey(taskId));

  if (!stored) {
    return false;
  }

  try {
    const mapping = JSON.parse(stored);
    if (mapping.eventId) {
      const event = await Calendar.ExpoCalendarEvent.get(mapping.eventId);
      await event.delete();
    }
  } finally {
    await AsyncStorage.removeItem(getEventKey(taskId));
  }

  return true;
}
