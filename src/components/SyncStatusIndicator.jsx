import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Cloud, HardDrive, RefreshCw } from "lucide-react";

export function SyncStatusIndicator({
  status,
  error = "",
  mode = "cloud",
  conflictPolicy = "merge",
  onModeChange,
  onConflictPolicyChange,
  onRefresh,
}) {
  const detailsRef = useRef(null);
  const isLocal = mode === "local";
  const isReading = error === "正在读取云端数据…";
  const isBusy = isReading || status.status === "syncing" || status.status === "conflict-resolving";
  const hasError = Boolean(error && !isReading);
  const isPending = status.status === "offline-pending";
  const label = isLocal ? "仅本地" : hasError ? "同步异常"
    : isBusy ? (status.status === "conflict-resolving" ? "合并中" : "同步中")
      : isPending ? "待同步" : status.lastSyncedAt ? "已同步" : "等待同步";
  const tone = isLocal ? "local" : hasError ? "error" : isBusy ? "syncing" : isPending ? "pending" : status.lastSyncedAt ? "synced" : "idle";
  const Icon = isLocal ? HardDrive : hasError ? AlertTriangle : isBusy ? RefreshCw : isPending ? AlertTriangle : status.lastSyncedAt ? CheckCircle2 : Cloud;
  const message = hasError ? error : status.message;

  useEffect(() => {
    function closeDetails(event) {
      const details = detailsRef.current;
      if (!details?.open) return;
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        details.open = false;
        details.querySelector("summary")?.focus();
      } else if (!details.contains(event.target)) {
        details.open = false;
      }
    }
    document.addEventListener("pointerdown", closeDetails);
    document.addEventListener("keydown", closeDetails);
    return () => {
      document.removeEventListener("pointerdown", closeDetails);
      document.removeEventListener("keydown", closeDetails);
    };
  }, []);

  return (
    <details ref={detailsRef} className={`sync-indicator is-${tone}`}>
      <summary className="sync-indicator-trigger" aria-label={`${isLocal ? "本地存储" : "云端同步"}：${label}，点击查看详情`}>
        <Icon size={14} aria-hidden="true" />
        <span role="status" aria-live="polite">{label}</span>
      </summary>
      <div className="sync-indicator-panel">
        <strong>数据保存方式</strong>
        <div className="sync-mode-options" role="group" aria-label="选择数据保存方式">
          <button
            className={`sync-mode-option${!isLocal ? " is-active" : ""}`}
            type="button"
            aria-pressed={!isLocal}
            onClick={() => onModeChange?.("cloud")}
          >
            <Cloud size={14} aria-hidden="true" />
            云端同步
          </button>
          <button
            className={`sync-mode-option${isLocal ? " is-active" : ""}`}
            type="button"
            aria-pressed={isLocal}
            onClick={() => onModeChange?.("local")}
          >
            <HardDrive size={14} aria-hidden="true" />
            仅本地
          </button>
        </div>
        {isLocal ? (
          <p className="sync-indicator-message">当前数据只保存在本机，不会上传云端。</p>
        ) : (
          <>
            <strong>冲突处理</strong>
            <div className="sync-mode-options" role="group" aria-label="选择冲突处理方式">
              <button
                className={`sync-mode-option${conflictPolicy === "local-wins" ? " is-active" : ""}`}
                type="button"
                aria-pressed={conflictPolicy === "local-wins"}
                onClick={() => onConflictPolicyChange?.("local-wins")}
              >
                本地覆盖云端
              </button>
              <button
                className={`sync-mode-option${conflictPolicy === "cloud-wins" ? " is-active" : ""}`}
                type="button"
                aria-pressed={conflictPolicy === "cloud-wins"}
                onClick={() => onConflictPolicyChange?.("cloud-wins")}
              >
                云端覆盖本地
              </button>
              <button
                className={`sync-mode-option${conflictPolicy === "merge" ? " is-active" : ""}`}
                type="button"
                aria-pressed={conflictPolicy === "merge"}
                onClick={() => onConflictPolicyChange?.("merge")}
              >
                按时间合并
              </button>
            </div>
            <p>{hasError ? "同步失败，请重试" : isBusy ? (status.status === "conflict-resolving" ? "正在合并其他设备的更新" : "正在同步数据…") : isPending ? "本机修改等待同步" : status.lastSyncedAt ? "本机数据已同步至云端" : "等待首次同步"}</p>
            {message ? <p className="sync-indicator-message">{message}</p> : null}
            {status.lastSyncedAt ? <small>上次同步：{new Date(status.lastSyncedAt).toLocaleString("zh-CN")}</small> : null}
            <button className="secondary-button" type="button" onClick={onRefresh} disabled={isBusy}>
              <RefreshCw size={14} aria-hidden="true" />
              {isBusy ? "正在同步" : "刷新数据"}
            </button>
          </>
        )}
      </div>
    </details>
  );
}
