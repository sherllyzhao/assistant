import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ClipboardList, Copy, LockKeyhole, Pin, PinOff, Plus, Search, ShieldCheck, X } from "lucide-react";
import { createId, formatDateTime, getPriorityMeta, getStatusMeta, getVaultCategoryMeta, normalizeVaultPlaintext } from "../lib/domain.js";
import { decryptVaultPayload } from "../lib/vaultCrypto.js";

const EMPTY = { ready: false, scope: null, tasks: [], vaultItems: [], message: "正在连接主窗口…" };
const UNLOCK_TTL = 2 * 60 * 1000;
const vaultFingerprint = (snapshot) => JSON.stringify(snapshot.vaultItems.map(({ id, encrypted }) => [id, encrypted]));

export function DesktopSticky({ kind }) {
  const bridge = window.sherlly;
  const isVault = kind === "vault";
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [pinned, setPinned] = useState(true);
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState({});
  const [busy, setBusy] = useState(false);
  const [unlocking, setUnlocking] = useState("");
  const [status, setStatus] = useState("");
  const snapshotRef = useRef(EMPTY);
  const epoch = useRef(0);
  const timers = useRef(new Map());
  const draftId = useRef(createId("task"));

  const lockAll = useCallback(() => {
    epoch.current += 1;
    for (const timer of timers.current.values()) window.clearTimeout(timer);
    timers.current.clear();
    setUnlocked({});
    setPassword("");
    setUnlocking("");
  }, []);

  const acceptSnapshot = useCallback((next) => {
    if (!next) return;
    const previous = snapshotRef.current;
    if (previous.scope !== next.scope) {
      setTitle(""); setQuery(""); draftId.current = createId("task");
    }
    if (!next.ready || previous.scope !== next.scope || vaultFingerprint(previous) !== vaultFingerprint(next)) {
      lockAll();
      setStatus("");
    }
    snapshotRef.current = next;
    setSnapshot(next);
  }, [lockAll]);

  useEffect(() => {
    let disposed = false;
    let events = 0;
    const stopSnapshots = bridge?.onStickySnapshot?.((next) => { events += 1; acceptSnapshot(next); });
    const stopHidden = bridge?.onWindowHidden?.(lockAll);
    const onVisibility = () => { if (document.hidden) lockAll(); };
    document.addEventListener("visibilitychange", onVisibility);
    const version = events;
    bridge?.getStickyState?.().then((state) => {
      if (disposed || !state) return;
      setPinned(state.alwaysOnTop);
      if (version === events) acceptSnapshot(state.snapshot);
    }).catch(() => { if (!disposed) setStatus("连接失败，请从托盘重新打开便签"); });
    return () => {
      disposed = true;
      stopSnapshots?.(); stopHidden?.();
      document.removeEventListener("visibilitychange", onVisibility);
      epoch.current += 1;
      for (const timer of timers.current.values()) window.clearTimeout(timer);
      timers.current.clear();
    };
  }, [bridge, acceptSnapshot, lockAll]);

  async function runCommand(command) {
    if (!bridge?.stickyCommand) throw new Error("请在桌面端使用便签");
    const result = await bridge.stickyCommand(snapshotRef.current.scope, command);
    if (!result?.ok) throw new Error(result?.message || "保存失败，请稍后重试");
    return result;
  }

  async function submitTask(event) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true); setStatus("");
    const scope = snapshotRef.current.scope;
    try {
      const result = await runCommand({ type: "add-task", id: draftId.current, title });
      if (scope !== snapshotRef.current.scope) return;
      setTitle(""); draftId.current = createId("task");
      setStatus(result.pending ? "已保存在本机，等待云端同步" : "任务已添加");
    } catch (error) { if (scope === snapshotRef.current.scope) setStatus(error.message); }
    finally { setBusy(false); }
  }

  async function completeTask(id) {
    if (busy) return;
    setBusy(true); setStatus("");
    const scope = snapshotRef.current.scope;
    try {
      const result = await runCommand({ type: "complete-task", id });
      if (scope === snapshotRef.current.scope) setStatus(result.pending ? "已保存在本机，等待云端同步" : "任务已完成");
    } catch (error) { if (scope === snapshotRef.current.scope) setStatus(error.message); }
    finally { setBusy(false); }
  }

  function lockItem(id) {
    epoch.current += 1;
    setUnlocking("");
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setUnlocked((current) => { const next = { ...current }; delete next[id]; return next; });
    setPassword("");
    setStatus("已锁定，敏感内容已隐藏");
  }

  async function unlockItem(item) {
    const generation = epoch.current;
    setUnlocking(item.id); setStatus("");
    try {
      const plaintext = normalizeVaultPlaintext(await decryptVaultPayload(item.encrypted, password));
      if (generation !== epoch.current || document.hidden) return;
      setUnlocked((current) => ({ ...current, [item.id]: plaintext }));
      window.clearTimeout(timers.current.get(item.id));
      timers.current.set(item.id, window.setTimeout(() => lockItem(item.id), UNLOCK_TTL));
      setPassword("");
      setStatus("已解锁，仅在此便签显示；2 分钟后自动锁定");
      runCommand({ type: "vault-audit", id: item.id, action: "unlock" }).catch((error) => {
        if (generation === epoch.current) setStatus(`已解锁，但操作日志保存失败：${error.message}`);
      });
    } catch {
      if (generation === epoch.current) setStatus("解锁失败，请检查保险箱主密码");
    } finally { if (generation === epoch.current) setUnlocking(""); }
  }

  async function copyValue(item, value) {
    if (!value) return;
    const generation = epoch.current;
    try {
      await bridge?.suppressClipboardCapture?.();
      if (generation !== epoch.current) return;
      await navigator.clipboard.writeText(value);
      await bridge?.scheduleSecretClipboardClear?.();
      if (generation !== epoch.current) return;
      setStatus("已复制，30 秒后清理剪贴板（不会清除随后复制的其他内容）");
      await runCommand({ type: "vault-audit", id: item.id, action: "copy" });
    } catch (error) { if (generation === epoch.current) setStatus(`复制或日志保存失败：${error.message}`); }
  }

  function openMain(taskId = "") {
    bridge?.openMainWindow?.({ view: isVault ? "vault" : "tasks", taskId }).catch(() => setStatus("打开主窗口失败，请从托盘重试"));
  }

  const items = (isVault ? snapshot.vaultItems : snapshot.tasks).filter((item) =>
    `${item.title} ${isVault ? item.tags?.join(" ") || "" : item.waitingFor || ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const HeadingIcon = isVault ? ShieldCheck : ClipboardList;

  return (
    <main className={`desktop-sticky sticky-${kind}`}>
      <header className="sticky-titlebar">
        <div className="sticky-heading"><HeadingIcon size={17} /><h1>{isVault ? "安全速记" : "任务便签"}</h1>
          <span className="sticky-count">{isVault ? snapshot.vaultItems.length : snapshot.tasks.length}</span></div>
        <div className="sticky-window-actions">
          <button type="button" className="sticky-icon-button" aria-label={pinned ? "取消置顶" : "置顶便签"} title={pinned ? "取消置顶" : "置顶便签"} aria-pressed={pinned}
            onClick={async () => { try { setPinned(await bridge.toggleStickyPin()); } catch { setStatus("切换置顶失败"); } }}>
            {pinned ? <Pin size={16} /> : <PinOff size={16} />}</button>
          <button type="button" className="sticky-icon-button" aria-label="打开主窗口" title="打开主窗口" onClick={() => openMain()}><ArrowUpRight size={18} /></button>
          <button type="button" className="sticky-icon-button" aria-label="隐藏便签" title="隐藏便签，可从托盘恢复" onClick={() => {
            lockAll(); bridge?.hideSticky?.().catch(() => setStatus("隐藏便签失败"));
          }}><X size={18} /></button>
        </div>
      </header>

      <div className="sticky-content">
        <div className="sticky-section-title"><span>{isVault ? "随手查，安全存" : "把要做的事留在眼前"}</span><span>{pinned ? "已置顶" : "未置顶"}</span></div>
        {!snapshot.ready ? <div className="sticky-empty"><HeadingIcon size={28} /><p>{snapshot.message || "正在读取数据…"}</p>
          <button type="button" className="sticky-primary-button" onClick={() => openMain()}>打开主窗口</button></div> : <>
          {!isVault && <form className="sticky-add-task" onSubmit={submitTask}>
            <input aria-label="快速新增任务" placeholder="添加一件要做的事…" maxLength={500} value={title} onChange={(event) => {
              setTitle(event.target.value); draftId.current = createId("task");
            }} disabled={busy} />
            <button type="submit" className="sticky-icon-button" disabled={busy || !title.trim()} aria-label="添加任务"><Plus size={20} /></button>
          </form>}
          {isVault && <form className="sticky-unlock-form" onSubmit={(event) => event.preventDefault()}>
            <LockKeyhole size={16} /><input type="password" autoComplete="off" aria-label="保险箱主密码" placeholder="主密码，仅在此便签解锁" value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" className="sticky-icon-button" aria-label="全部锁定" title="全部锁定" onClick={lockAll}><ShieldCheck size={17} /></button>
          </form>}
          <label className="sticky-search"><Search size={15} /><input aria-label={isVault ? "搜索安全速记" : "搜索任务"} placeholder={isVault ? "搜索名称、标签" : "搜索任务"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <div className="sticky-list">
            {items.length === 0 && <div className="sticky-empty"><HeadingIcon size={28} /><p>{query ? "没有找到匹配内容" : isVault ? "还没有安全速记" : "暂时没有待办，轻松一下"}</p>
              {isVault && !query && <button type="button" className="sticky-text-button" onClick={() => openMain()}>去主窗口新增</button>}</div>}
            {items.map((item) => !isVault ? <article className="sticky-task-card" key={item.id}>
              <button type="button" className="sticky-complete" disabled={busy} aria-label={`完成任务：${item.title}`} title="标记完成" onClick={() => completeTask(item.id)}><Check size={13} /></button>
              <button type="button" className="sticky-task-detail" onClick={() => openMain(item.id)}><span className="sticky-item-title">{item.title}</span>
                <span className="sticky-task-meta"><span className={`sticky-priority priority-${item.priority}`}>{getPriorityMeta(item.priority).label}</span><span>{getStatusMeta(item.status).label}</span>
                  {item.dueAt && <span>{formatDateTime(item.dueAt)}</span>}</span></button>
            </article> : <article className="sticky-vault-card" key={item.id}>
              <div className="sticky-vault-heading"><span className="sticky-vault-icon"><LockKeyhole size={16} /></span><div><h2>{item.title}</h2><span>{getVaultCategoryMeta(item.category).label}</span></div>
                <button type="button" className="sticky-text-button" disabled={Boolean(unlocking) || (!unlocked[item.id] && !password)}
                  onClick={() => unlocked[item.id] ? lockItem(item.id) : unlockItem(item)}>{unlocked[item.id] ? "锁定" : unlocking === item.id ? "解锁中…" : "解锁"}</button></div>
              {!unlocked[item.id] ? <div className="sticky-masked">{item.usernameHint || "敏感内容已隐藏"}<span>••••••••</span></div> : <div className="sticky-secret-fields">
                {unlocked[item.id].url && <SecretField label="地址" value={unlocked[item.id].url} onCopy={(value) => copyValue(item, value)} />}
                {unlocked[item.id].accounts.map((account, index) => <div className="sticky-secret-account" key={index}>
                  {unlocked[item.id].accounts.length > 1 && <span>账号 {index + 1}</span>}
                  {account.username && <SecretField label="账号" value={account.username} onCopy={(value) => copyValue(item, value)} />}
                  {account.password && <SecretField label="密码" value={account.password} onCopy={(value) => copyValue(item, value)} />}
                  {account.note && <SecretField label="备注" value={account.note} onCopy={(value) => copyValue(item, value)} />}
                </div>)}
                {unlocked[item.id].note && <SecretField label="速记" value={unlocked[item.id].note} onCopy={(value) => copyValue(item, value)} />}
              </div>}
            </article>)}
          </div>
        </>}
      </div>
      <footer className="sticky-footer"><span className="sticky-status" role="status">{status || snapshot.message || (isVault ? "默认隐藏 · 解锁后 2 分钟自动锁定" : "与主窗口共用任务数据")}</span>
        <button type="button" className="sticky-text-button" onClick={() => openMain()}>{isVault ? "管理速记" : "完整看板"}<ArrowUpRight size={13} /></button></footer>
    </main>
  );
}

function SecretField({ label, value, onCopy }) {
  return <div className="sticky-secret-field"><span>{label}</span><span className="sticky-secret-value">{value}</span>
    <button type="button" className="sticky-icon-button" aria-label={`复制${label}`} title={`复制${label}`} onClick={() => onCopy(value)}><Copy size={14} /></button></div>;
}
