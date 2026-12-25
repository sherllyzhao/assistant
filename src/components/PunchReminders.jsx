import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, RefreshCw, Settings2 } from "lucide-react";

function slotStatus(slot, state) {
  if (slot.punched) return `已打 ${slot.punched}`;
  if (!state.configured) return "未配置";
  if (state.error) return "无法核验";
  if (!slot.due) return "未到时间";
  return slot.checked ? "未打卡" : "待核验";
}

export function PunchReminders({ api, weekDays }) {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cookie = useRef(null);
  const tokens = useRef(null);

  // Poll only the local snapshot. Opening this panel never triggers HR requests.
  useEffect(() => {
    if (busy) return;
    let active = true;
    async function readState() {
      try {
        const snapshot = await api("state");
        if (active) setState(snapshot);
      } catch {
        if (active) setError("无法读取打卡状态，请重启桌面端。");
      }
    }
    readState();
    const timer = window.setInterval(readState, 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, busy]);

  async function perform(action, values) {
    setBusy(true);
    setError("");
    try {
      const result = await api(action, values);
      if (result.error) {
        setError(result.error);
        return;
      }
      setState(result.state);
      setDraft(null);
    } catch {
      setError("打卡操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  if (!state) return error ? <p className="sync-error-banner" role="alert">{error}</p> : null;
  const { settings, configured, slots } = state;
  const total = slots.filter(slot => slot.punched).length;
  const checked = state.checkedAt && new Date(state.checkedAt).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
  const progress = state.error || !checked ? "—" : total;
  const status = !configured ? "未连接" : !settings.enabled ? "已暂停" : state.blocked ? "核验暂停"
    : !state.today ? "今日休息" : total === 3 ? "今日已完成" : "到点核验，缺卡每 5 分钟提醒";

  function toggleDay(day) {
    const days = draft.days.includes(day) ? draft.days.filter(d => d !== day) : [...draft.days, day];
    setDraft({ ...draft, days });
  }

  return (
    <section className="reminder-editor punch-panel" aria-label="智能打卡提醒">
      <div className="punch-bar">
        <strong>智能打卡提醒 <span className="punch-count">{progress} / 3</span></strong>
        {!draft && <div className="punch-actions">
          {configured && <>
            <label className="reminder-repeat-control">
              <input type="checkbox" role="switch" aria-label="启用智能打卡提醒" checked={settings.enabled} disabled={busy}
                onChange={() => perform("save", { ...settings, enabled: !settings.enabled })} />
              {settings.enabled ? "开启" : "暂停"}
            </label>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => perform("refresh")}>
              <RefreshCw size={15} />立即刷新
            </button>
          </>}
          <button type="button" className="secondary-button" disabled={busy} onClick={() => {
            setError("");
            setDraft({ ...settings, enabled: configured ? settings.enabled : true });
          }}><Settings2 size={15} />{configured ? "打卡设置" : "配置打卡"}</button>
        </div>}
      </div>
      <div className="punch-slots">
        {slots.map((slot, i) => (
          <div className="punch-slot" key={slot.label}>
            <span>{slot.label}</span>
            {draft ? <input type="time" aria-label={`${slot.label}检测时间`} value={draft.times[i]} disabled={busy}
              onChange={event => setDraft({ ...draft, times: draft.times.map((t, j) => i === j ? event.target.value : t) })} />
              : <time>{slot.at}</time>}
            <span className={slot.punched ? "is-punched" : ""}>
              {slot.punched ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}{slotStatus(slot, state)}
            </span>
          </div>
        ))}
      </div>
      <p className="reminders-repeat-note" role="status">
        北京时间 · {status}{checked ? ` · 最近核验 ${checked}` : ""}{busy ? " · 正在处理…" : ""}
      </p>
      {(error || state.error) && <p role="alert" className="sync-error-banner">{error || state.error}</p>}
      {draft && <>
        <fieldset className="reminder-days-fieldset" disabled={busy}>
          <legend>重复日期</legend>
          <div className="reminder-day-options">
            {weekDays.map(({ value, label }) => <button key={value} type="button" aria-label={`打卡周${label}`}
              aria-pressed={draft.days.includes(value)} className={draft.days.includes(value) ? "is-selected" : ""}
              onClick={() => toggleDay(value)}>{label}</button>)}
          </div>
        </fieldset>
        <label className="punch-cookie">HR Cookie
          <input type="password" autoComplete="off" spellCheck={false} ref={cookie} disabled={busy} maxLength={8192}
            placeholder={configured ? "已加密保存，留空沿用，填入新值可更新" : "粘贴 hr.china9.cn 的完整 Cookie 值"} />
        </label>
        <label className="punch-cookie">tokens 参数
          <input type="password" autoComplete="off" spellCheck={false} ref={tokens} disabled={busy} maxLength={256}
            placeholder={configured ? "留空沿用原值，旧版首次使用请补填" : "粘贴 Form Data 中的 tokens 值"} />
        </label>
        <p className="reminders-repeat-note">只查询打卡记录，不代打卡。Cookie 和 tokens 仅在本机加密保存，不随账号同步。新凭据核验成功后才保存。{!configured && "首次保存后自动开启。"}</p>
        <div className="punch-actions">
          {configured && <button type="button" className="secondary-button" disabled={busy} onClick={() => {
            if (window.confirm("清除本机打卡设置、Cookie 和 tokens，并停止打卡提醒？")) perform("clear");
          }}>清除配置</button>}
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>取消</button>
          <button type="button" className="primary-button" disabled={busy || !draft.days.length} onClick={() => {
            const value = cookie.current.value.trim();
            const tokenValue = tokens.current.value.trim();
            cookie.current.value = "";
            tokens.current.value = "";
            perform("save", { ...draft, cookie: value, tokens: tokenValue });
          }}>{busy ? "正在核验…" : "测试连接并保存"}</button>
        </div>
      </>}
    </section>
  );
}
