import { useEffect, useRef, useState } from "react";
import { getWeComStatus, setWeComEnabled } from "../lib/storage.js";
import { createWeComPoller } from "../lib/wecomPolling.js";
import { formatDateTime } from "../lib/domain.js";

export function useWeComSync({ accountId, cloudEnabled, refreshData, onError }) {
  const actions = useRef({ refreshData, onError });
  actions.current = { refreshData, onError };
  useEffect(() => {
    if (!accountId || !cloudEnabled) return;
    const poller = createWeComPoller({
      getStatus: () => getWeComStatus(accountId),
      refreshData: () => actions.current.refreshData(),
      onError: (error) => {
        if (error.status === 401) actions.current.onError(error);
      },
    });
    const poll = () => {
      if (document.visibilityState !== "hidden") void poller.tick();
    };
    poll();
    const interval = window.setInterval(poll, 30000);
    window.addEventListener("focus", poll);
    window.addEventListener("sherlly:wecom-settings", poll);
    return () => {
      poller.stop();
      window.clearInterval(interval);
      window.removeEventListener("focus", poll);
      window.removeEventListener("sherlly:wecom-settings", poll);
    };
  }, [accountId, cloudEnabled]);
}

export function WeComConnectionPanel({ accountId, cloudEnabled, refreshData }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    if (accountId && cloudEnabled) {
      setBusy(true);
      getWeComStatus(accountId).then((result) => {
        if (alive.current) setStatus(result);
      }).catch((error) => {
        if (alive.current) setMessage(error.message);
      }).finally(() => {
        if (alive.current) setBusy(false);
      });
    }
    return () => { alive.current = false; };
  }, [accountId, cloudEnabled]);

  async function update(enabled) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = enabled === undefined
        ? await getWeComStatus(accountId)
        : await setWeComEnabled(enabled, accountId);
      if (!alive.current) return;
      setStatus(result);
      if (enabled !== undefined) window.dispatchEvent(new Event("sherlly:wecom-settings"));
      await refreshData();
    } catch (error) {
      if (alive.current) setMessage(error.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  return (
    <section className="profile-card external-connection-card" aria-label="企业微信应用接入">
      <div className="external-connection-card-heading">
        <strong>企业微信自建应用</strong>
        <span role="status">{status?.receiving ? "接收中" : status?.enabled ? "等待配置" : "未启用"}</span>
      </div>
      <p>向企业微信应用发送文字，系统按北京时间提取任务、负责人和截止时间，先放入候选任务池，确认后创建任务。</p>
      <p className="profile-muted">仅接收发给该应用的消息。使用规则分析，疑似密码、密钥等内容不会保存原文。</p>
      {!cloudEnabled || !accountId ? <p>登录已配置云端服务的 Sherlly 账号后即可启用。</p> : null}
      {status ? (
        <>
          <p>{!status.configured ? "请管理员先配置企业微信接入。" :
            !status.mapped ? "请管理员将你的企业微信成员映射到此 Sherlly 账号。" :
              status.receiving ? "已启用，打开应用时每 30 秒同步新候选；也可手动刷新。" : "账号已就绪，启用后开始接收消息。"}</p>
          {status.lastReceivedAt ? <small>最近收到消息：{formatDateTime(status.lastReceivedAt)}</small> : null}
          <details>
            <summary>管理员配置参考</summary>
            <p>Sherlly 用户 ID：<code>{status.userId}</code></p>
            <p>回调地址：<code>{status.callbackUrl}</code></p>
            <p>将企业微信成员 UserID 映射到上述账号，并配置 CorpID、AgentID、Token 和 EncodingAESKey。此页面不收集密钥。</p>
          </details>
        </>
      ) : null}
      {message ? <p role="alert">{message}</p> : null}
      {cloudEnabled && accountId ? (
        <div className="external-connection-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={() => update()}>
            {busy ? "处理中" : "刷新状态和候选"}
          </button>
          <button className="primary-button" type="button"
            disabled={busy || !status || (!status.enabled && (!status.configured || !status.mapped))}
            onClick={() => update(!status.enabled)}>
            {status?.enabled ? "暂停接收" : "我已确认范围，启用接收"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
