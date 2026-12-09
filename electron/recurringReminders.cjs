const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function isRecurringReminderDue(reminder, now = new Date()) {
  if (!reminder || reminder.enabled !== true) return false;
  const [hour, minute] = String(reminder.time || "").split(":").map(Number);
  const days = Array.isArray(reminder.days) ? reminder.days : [];
  return Number.isInteger(hour) && Number.isInteger(minute)
    && hour === now.getHours() && minute === now.getMinutes() && days.includes(now.getDay());
}

function getReminderOccurrenceKey(reminder, now = new Date()) {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const days = Array.isArray(reminder.days) ? [...reminder.days].sort((left, right) => left - right).join(",") : "";
  return `${reminder.id}:${date}:${reminder.time}:${days}`;
}

function normalizeReminderDefinition(draft, existing = null) {
  const title = typeof draft?.title === "string" ? draft.title.trim() : "";
  const { id, time, days, enabled } = draft || {};

  if (!id || !title || title.length > 120 || typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    || !Array.isArray(days) || days.length === 0 || days.length > 7
    || !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    || new Set(days).size !== days.length || typeof enabled !== "boolean") {
    throw new Error("Invalid reminder");
  }

  const item = {
    id,
    title,
    time,
    days: [...days].sort((left, right) => left - right),
    enabled,
    repeatEnabled: draft.repeatEnabled === true,
    repeatMinutes: Number.isInteger(Number(draft.repeatMinutes)) && Number(draft.repeatMinutes) >= 1 && Number(draft.repeatMinutes) <= 60 ? Number(draft.repeatMinutes) : 5,
  };

  if (draft.createdAt) item.createdAt = String(draft.createdAt);
  if (draft.updatedAt) item.updatedAt = String(draft.updatedAt);
  if (existing?.lastOccurrence) item.lastOccurrence = existing.lastOccurrence;
  const sameSchedule = existing?.enabled && item.enabled && existing.time === item.time
    && JSON.stringify(existing.days) === JSON.stringify(item.days)
    && existing.repeatEnabled === item.repeatEnabled && existing.repeatMinutes === item.repeatMinutes;
  if (sameSchedule && existing.repeatUntil && existing.nextRepeatAt) {
    item.repeatUntil = existing.repeatUntil;
    item.nextRepeatAt = existing.nextRepeatAt;
  }
  return item;
}

function createReminderStore(filePath) {
  let reminders = [];
  let readError;
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(saved)) throw new Error("Invalid reminder file");
    reminders = saved;
  } catch (error) {
    if (error.code !== "ENOENT") readError = error;
  }

  function commit(next) {
    if (readError) throw readError;
    const temporaryPath = `${filePath}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(temporaryPath, JSON.stringify(next), "utf8");
    fs.renameSync(temporaryPath, filePath);
    reminders = next;
    return reminders;
  }

  return {
    list() {
      if (readError) throw readError;
      return reminders;
    },
    hasEnabled: () => reminders.some((item) => item?.enabled === true),
    save(draft) {
      const id = draft?.id || randomUUID();
      const existing = id ? reminders.find((item) => item?.id === id) : null;
      const item = normalizeReminderDefinition({ ...draft, id }, existing);
      return commit(existing ? reminders.map((entry) => entry === existing ? item : entry) : [...reminders, item]);
    },
    remove(id) {
      return commit(reminders.filter((item) => item?.id !== id));
    },
    replace(definitions) {
      if (!Array.isArray(definitions)) throw new Error("Invalid reminders");
      const currentById = new Map(reminders.map((reminder) => [reminder.id, reminder]));
      return commit(definitions.map((definition) =>
        normalizeReminderDefinition(definition, currentById.get(definition?.id))));
    },
    takeDue(now = new Date()) {
      const due = [];
      const timestamp = now.getTime();
      const next = reminders.map((item) => {
        if (isRecurringReminderDue(item, now)) {
          const occurrence = getReminderOccurrenceKey(item, now);
          if (item.lastOccurrence !== occurrence) {
            due.push(item);
            const updated = { ...item, lastOccurrence: occurrence };
            if (item.repeatEnabled && item.repeatMinutes >= 1 && item.repeatMinutes <= 60) {
              updated.repeatUntil = timestamp + item.repeatMinutes * 60000;
              updated.nextRepeatAt = timestamp + 60000;
            }
            return updated;
          }
        }
        if (item.enabled && item.repeatEnabled && item.nextRepeatAt && timestamp >= item.nextRepeatAt && item.nextRepeatAt <= item.repeatUntil && timestamp < item.repeatUntil + 15000) {
          due.push(item);
          return { ...item, nextRepeatAt: item.nextRepeatAt + (Math.floor((timestamp - item.nextRepeatAt) / 60000) + 1) * 60000 };
        }
        return item;
      });
      if (due.length) commit(next);
      return due;
    },
  };
}

module.exports = { createReminderStore };
