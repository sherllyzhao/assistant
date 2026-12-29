import { useState } from "react";
import { BellRing, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { PunchReminders } from "./PunchReminders.jsx";

const weekDays = [
  { value: 1, label: "一" },
  { value: 2, label: "二" },
  { value: 3, label: "三" },
  { value: 4, label: "四" },
  { value: 5, label: "五" },
  { value: 6, label: "六" },
  { value: 0, label: "日" },
];

function createEmptyDraft() {
  return { title: "", time: "09:00", days: [0, 1, 2, 3, 4, 5, 6], repeatEnabled: true };
}

function getLocalDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDays(days = []) {
  if (days.length === 7) return "每天";
  if (days.length === 5 && [1, 2, 3, 4, 5].every((day) => days.includes(day))) return "工作日";
  if (days.length === 2 && [0, 6].every((day) => days.includes(day))) return "周末";
  return weekDays.filter((day) => days.includes(day.value)).map((day) => `周${day.label}`).join("、") || "未选择日期";
}

export function RemindersPanel({ error: runtimeError = "", onDelete, onSave, reminders = [] }) {
  const today = getLocalDateKey();
  const [draft, setDraft] = useState(createEmptyDraft);
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function updateReminders(action, onSuccess) {
    setBusy(true);
    setError("");
    try {
      await action();
      onSuccess?.();
    } catch {
      setError("未能保存闹钟变更，请重试。");
    } finally {
      setBusy(false);
    }
  }

  function resetDraft() {
    setEditingId("");
    setDraft(createEmptyDraft());
  }

  function submitReminder(event) {
    event.preventDefault();
    const title = draft.title.trim();
    if (busy || !title || draft.days.length === 0) return;
    const existing = reminders.find((item) => item.id === editingId);
    updateReminders(() => onSave({ ...draft, title, id: existing?.id, enabled: existing?.enabled ?? true }), resetDraft);
  }

  function editReminder(reminder) {
    setEditingId(reminder.id);
    setDraft({
      title: reminder.title || "",
      time: reminder.time || "09:00",
      days: Array.isArray(reminder.days) ? reminder.days : [0, 1, 2, 3, 4, 5, 6],
      repeatEnabled: reminder.repeatEnabled !== false,
    });
  }

  function toggleDay(day) {
    setDraft((current) => ({
      ...current,
      days: current.days.includes(day)
        ? current.days.filter((value) => value !== day)
        : [...current.days, day].sort((left, right) => left - right),
    }));
  }

  return (
    <section className="reminders-page" aria-label="每日提醒管理">
      <div className="section-toolbar">
        <div>
          <p className="eyebrow">Daily reminders</p>
          <h2>每日提醒</h2>
        </div>
        <span className="reminders-runtime-note">关闭窗口后转入托盘；法定放假日不提醒，调休补班日按周几设置执行</span>
      </div>
      {error || runtimeError ? <p className="sync-error-banner" role="alert">{error || runtimeError}</p> : null}

      {window.sherlly?.punchReminders && <PunchReminders api={window.sherlly.punchReminders} weekDays={weekDays} />}

      <form className="reminder-editor" onSubmit={submitReminder}>
        <div className="reminder-editor-fields">
          <label>
            提醒内容
            <input autoComplete="off" maxLength={120} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder="例如：喝水、提交日报" required value={draft.title} />
          </label>
          <label>
            提醒时间
            <input onChange={(event) => setDraft((current) => ({ ...current, time: event.target.value }))} required type="time" value={draft.time} />
          </label>
        </div>
        <fieldset className="reminder-days-fieldset">
          <legend>重复日期</legend>
          <div className="reminder-day-options">
            {weekDays.map((day) => (
              <button aria-label={`周${day.label}`} aria-pressed={draft.days.includes(day.value)} className={draft.days.includes(day.value) ? "is-selected" : ""} key={day.value} onClick={() => toggleDay(day.value)} type="button">
                {day.label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="reminder-repeat-settings">
          <label className="reminder-repeat-control">
            <input aria-describedby="reminder-repeat-description" checked={draft.repeatEnabled} disabled={busy} onChange={(event) => setDraft((current) => ({ ...current, repeatEnabled: event.target.checked }))} role="switch" type="checkbox" />
            <span>持续重复提醒</span>
          </label>
          <p className="reminders-repeat-note" id="reminder-repeat-description">
            {draft.repeatEnabled
              ? "到点后每 5 分钟提醒一次，勾选“已完成”后停止；取消勾选可恢复。"
              : "每个选定日期到点提醒一次，不再重复催办；勾选“已完成”后停止提醒。"}
          </p>
        </div>
        <div className="reminder-editor-actions">
          {editingId ? <button className="secondary-button" onClick={resetDraft} type="button"><X size={16} />取消编辑</button> : null}
          <button className="primary-button" disabled={busy || !draft.title.trim() || !draft.time || draft.days.length === 0} type="submit">
            {editingId ? <Save size={16} /> : <Plus size={16} />}
            {editingId ? "保存修改" : "添加提醒"}
          </button>
        </div>
      </form>

      <div className="reminder-list" aria-live="polite">
        {reminders.length === 0 ? (
          <div className="empty-state"><BellRing size={22} /><span>还没有每日提醒</span></div>
        ) : reminders.slice().sort((left, right) => String(left.time).localeCompare(String(right.time))).map((reminder) => (
          <article className={`reminder-row ${reminder.enabled === false ? "is-disabled" : ""}`} key={reminder.id}>
            <label className="reminder-enable-control" title={reminder.enabled === false ? "启用提醒" : "暂停提醒"}>
              <input aria-label={`启用 ${reminder.title}`} checked={reminder.enabled} disabled={busy} onChange={() => updateReminders(() => onSave({ ...reminder, enabled: !reminder.enabled }))} type="checkbox" />
            </label>
            <time className="reminder-time">{reminder.time}</time>
            <div className="reminder-row-copy">
              <strong>{reminder.title}</strong>
              <span>{formatDays(reminder.days)} · {reminder.repeatEnabled === false ? "到点提醒一次" : "每 5 分钟提醒，完成后停止"}</span>
            </div>
            <div className="reminder-row-controls">
              <label className="reminder-repeat-control">
                <input aria-label={`${reminder.title} 持续重复提醒`} checked={reminder.repeatEnabled !== false} disabled={busy} onChange={(event) => updateReminders(() => onSave({ ...reminder, repeatEnabled: event.target.checked }))} role="switch" type="checkbox" />
                <span>持续提醒</span>
              </label>
              <label className={`reminder-complete-control ${reminder.completedDate === today ? "is-complete" : ""}`}>
                <input aria-label={`${reminder.title} 已完成`} checked={reminder.completedDate === today} disabled={busy || reminder.enabled === false} onChange={(event) => updateReminders(() => onSave({ ...reminder, completedDate: event.target.checked ? today : "" }))} type="checkbox" />
                <span>已完成</span>
              </label>
            </div>
            <button className="icon-button reminder-edit-button" disabled={busy} onClick={() => editReminder(reminder)} title="编辑提醒" type="button"><Pencil size={16} /></button>
            <button className="icon-button danger reminder-delete-button" disabled={busy} onClick={() => updateReminders(() => onDelete(reminder.id), () => {
              if (editingId === reminder.id) resetDraft();
            })} title="删除提醒" type="button"><Trash2 size={16} /></button>
          </article>
        ))}
      </div>
    </section>
  );
}
