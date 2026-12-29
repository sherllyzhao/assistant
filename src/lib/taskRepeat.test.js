import { describe, expect, it } from "vitest";
import {
  createDailySlotReminderRecord,
  createTask,
  formatTaskRepeat,
  getDailyProgress,
  getPendingDailySlotReminder,
  isTaskScheduledOnDate,
  normalizeTaskRepeat,
  reactivateRecurringTask,
  shouldReactivateRecurringTask,
  shouldRemindTask,
} from "./domain.js";

describe("task repeat schedules", () => {
  it("keeps legacy tasks daily and normalizes selected weekdays and month days", () => {
    expect(normalizeTaskRepeat({})).toEqual({ repeatMode: "daily", repeatWeekdays: [], repeatMonthDays: [] });
    expect(normalizeTaskRepeat({ repeatMode: "weekly", repeatWeekdays: [1, 1, 9, 0] })).toEqual({
      repeatMode: "weekly", repeatWeekdays: [0, 1], repeatMonthDays: [],
    });
    expect(formatTaskRepeat({ repeatMode: "monthly", repeatMonthDays: [31, 1, 31] })).toBe("每月 1、31 号");
  });

  it("makes weekly slots available only on selected weekdays and in their time window", () => {
    const task = createTask({ title: "周一整理", repeatMode: "weekly", repeatWeekdays: [1], dailySlotValues: ["morning"] }, new Date(2026, 11, 7, 8));
    const scheduled = new Date(2026, 11, 7, 8);
    const offDay = new Date(2026, 11, 8, 8);
    const tooEarly = new Date(2026, 11, 7, 5);

    expect(isTaskScheduledOnDate(task, scheduled)).toBe(true);
    expect(getDailyProgress(task, scheduled)).toMatchObject({ isScheduledDate: true, available: 1 });
    expect(getDailyProgress(task, offDay)).toMatchObject({ isScheduledDate: false, available: 0, missed: 0 });
    expect(getDailyProgress(task, tooEarly).available).toBe(0);
    expect(getPendingDailySlotReminder(task, offDay)).toBeNull();
  });

  it("skips month dates that do not exist and resets completion on each scheduled date", () => {
    const task = createTask({ title: "月末复核", repeatMode: "monthly", repeatMonthDays: [31], dailySlotValues: ["morning"] }, new Date(2026, 0, 1));
    const february = new Date(2026, 1, 28, 8);
    const march = new Date(2026, 2, 31, 8);
    const completed = {
      ...task,
      completionRecords: [{ completedAt: new Date(2026, 1, 1, 8).toISOString(), slot: "morning" }],
    };

    expect(isTaskScheduledOnDate(task, february)).toBe(false);
    expect(getDailyProgress(completed, february).isReached).toBe(false);
    expect(isTaskScheduledOnDate(task, march)).toBe(true);
    expect(getDailyProgress(completed, march)).toMatchObject({ available: 1, done: 0 });
  });

  it("uses slot reminders for recurring tasks and preserves the daily reminder path", () => {
    const now = new Date(2026, 11, 7, 8);
    const recurring = createTask({ title: "周一晨间任务", repeatMode: "weekly", repeatWeekdays: [1], dailySlotValues: ["morning"] }, now);
    const daily = createTask({ title: "普通截止提醒", dueAt: new Date(2026, 11, 7, 8).toISOString() }, new Date(2026, 11, 6, 8));
    const slot = getPendingDailySlotReminder(recurring, now);

    expect(slot?.value).toBe("morning");
    expect(shouldRemindTask(recurring, now)).toBe(false);
    expect(getPendingDailySlotReminder({ ...recurring, dailySlotReminderRecords: [createDailySlotReminderRecord(recurring, slot, now)] }, now)).toBeNull();
    expect(shouldRemindTask(daily, new Date(2026, 11, 7, 8, 30))).toBe(true);
  });

  it("honors the optional reminder window for weekly and monthly plans", () => {
    const task = createTask({
      title: "指定期间例行复核",
      repeatMode: "monthly",
      repeatMonthDays: [7],
      dailySlotValues: ["morning"],
      reminderStartAt: new Date(2026, 11, 7, 9).toISOString(),
      reminderEndAt: new Date(2026, 11, 7, 11).toISOString(),
    }, new Date(2026, 11, 1));
    expect(getPendingDailySlotReminder(task, new Date(2026, 11, 7, 8))).toBeNull();
    expect(getPendingDailySlotReminder(task, new Date(2026, 11, 7, 9))?.value).toBe("morning");
    expect(getPendingDailySlotReminder(task, new Date(2026, 11, 7, 11, 1))).toBeNull();
    expect(getPendingDailySlotReminder({ ...task, status: "done" }, new Date(2026, 11, 7, 9))).toBeNull();
  });

  it("supports multiple weekdays, leap dates, and empty selections without accidental reminders", () => {
    const weekly = { repeatMode: "weekly", repeatWeekdays: [1, 3] };
    expect(isTaskScheduledOnDate(weekly, new Date(2026, 11, 7))).toBe(true);
    expect(isTaskScheduledOnDate(weekly, new Date(2026, 11, 9))).toBe(true);
    expect(isTaskScheduledOnDate(weekly, new Date(2026, 11, 10))).toBe(false);
    const monthly = { repeatMode: "monthly", repeatMonthDays: [29, 31] };
    expect(isTaskScheduledOnDate(monthly, new Date(2028, 1, 29))).toBe(true);
    expect(isTaskScheduledOnDate(monthly, new Date(2027, 1, 28))).toBe(false);
    expect(isTaskScheduledOnDate({ repeatMode: "weekly", repeatWeekdays: [] }, new Date(2026, 11, 7))).toBe(false);
  });

  it("preserves repeat settings on serialization and stops reminders after a completion", () => {
    const now = new Date(2026, 11, 7, 8);
    const task = JSON.parse(JSON.stringify(createTask({ title: "例行复核", repeatMode: "weekly", repeatWeekdays: [1, 3], dailySlotValues: ["morning"] }, now)));
    expect(normalizeTaskRepeat(task)).toMatchObject({ repeatMode: "weekly", repeatWeekdays: [1, 3] });
    const completed = { ...task, completionRecords: [{ completedAt: now.toISOString(), slot: "morning" }] };
    expect(getDailyProgress(completed, now)).toMatchObject({ isReached: true, available: 0 });
    expect(getPendingDailySlotReminder(completed, now)).toBeNull();
    expect(getPendingDailySlotReminder(completed, new Date(2026, 11, 9, 8))?.value).toBe("morning");
  });

  it("reactivates a completed recurring task on the next scheduled date", () => {
    const task = createTask({
      title: "周一复核",
      repeatMode: "weekly",
      repeatWeekdays: [1],
      dailySlotValues: ["morning"],
      status: "done",
    }, new Date(2026, 11, 7, 8));

    expect(shouldReactivateRecurringTask(task, new Date(2026, 11, 7, 9))).toBe(false);
    expect(shouldReactivateRecurringTask(task, new Date(2026, 11, 14, 8))).toBe(true);
    expect(shouldReactivateRecurringTask(task, new Date(2026, 11, 15, 8))).toBe(false);
    expect(shouldReactivateRecurringTask({ ...task, status: "cancelled" }, new Date(2026, 11, 14, 8))).toBe(false);
  });

  it("resets a completed recurring task to todo when reactivated", () => {
    const completedAt = new Date(2026, 11, 7, 9);
    const nextMonday = new Date(2026, 11, 14, 8);
    const task = createTask({
      title: "周一复核",
      repeatMode: "weekly",
      repeatWeekdays: [1],
      dailySlotValues: ["morning"],
      status: "done",
    }, completedAt);

    expect(reactivateRecurringTask(task, nextMonday)).toMatchObject({
      status: "todo",
      completedAt: "",
      updatedAt: nextMonday.toISOString(),
    });
  });
});
