import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock3,
  Columns2,
  Copy,
  Download,
  Eye,
  ExternalLink,
  FileText,
  Filter,
  HelpCircle,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  ListChecks,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquareText,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Target,
  Trash2,
  UserRound,
  Upload,
  Wand2,
  Volume2,
  VolumeX,
  ClipboardCheck,
  ClipboardX,
  X,
} from "lucide-react";
import {
  candidateToDraft,
  createLog,
  createDailySlotReminderRecord,
  createAiWorkspaceAnswer,
  createTask,
  createId,
  createClipboardCandidates,
  dailySlots,
  repeatModes,
  repeatWeekDays,
  normalizeTaskRepeat,
  formatTaskRepeat,
  detectCandidatesFromText,
  detectVaultCandidatesFromText,
  createDailyReport,
  createAttachment,
  createFollowUpDraft,
  createFollowUpLog,
  createExternalConnection,
  createScheduleSuggestions,
  createTaskOrganizingSuggestions,
  createVaultPlaintext,
  createVaultUsernameHint,
  createEmptyVaultAccount,
  createEmptyVaultDraft,
  createWorkMemoryLibrary,
  DEFAULT_FTP_CLIENT_PATH,
  emptyTaskDraft,
  externalConnectionProviders,
  externalConnectionStatuses,
  filterLogsByRange,
  formatDateTime,
  getDailyProgress,
  getDailySlotReminderKey,
  getPendingDailySlotReminder,
  getPriorityMeta,
  getReminderIntervalMinutes,
  getStatusMeta,
  getTaskReminderAt,
  getTaskReminderWindow,
  isActiveTask,
  isFollowUpDue,
  shouldReactivateRecurringTask,
  shouldRemindFollowUp,
  isOverdue,
  launchActionTypes,
  logRanges,
  maskSecretValue,
  normalizeLaunchAction,
  normalizeAttachments,
  normalizeFollowUpAt,
  normalizeFollowUpDraft,
  normalizeFollowUpNote,
  normalizeExternalConnections,
  normalizeWaitingFor,
  normalizeDailySlotReminderRecords,
  normalizeDailyTarget,
  normalizeDailySlots,
  normalizeReminderWindow,
  normalizeTags,
  normalizeWorkDomain,
  normalizeVaultItem,
  normalizeVaultItems,
  normalizeVaultPlaintext,
  toVaultAccountDrafts,
  priorities,
  shouldRemindCandidate,
  shouldRemindTask,
  taskStatuses,
  toDateTimeInputValue,
  grantExternalConnectionConsent,
  revokeExternalConnection,
  upsertExternalConnection,
  vaultCategories,
  workDomains,
} from "./lib/domain.js";
import { decryptVaultPayload, encryptVaultPayload, hasVaultCryptoSupport } from "./lib/vaultCrypto.js";
import {
  initialData,
  changePassword,
  changeUsername,
  isSameData,
  launchAction,
  loadAppData,
  mergeData,
  saveAppData,
  sendNotification,
  selectAttachments,
  getAttachmentPreview,
  getGoogleCalendarStatus,
  getStoredAccount,
  loadDataSnapshot,
  getSyncConflictPolicy,
  getSyncMode,
  getSyncDeviceId,
  getSyncStatus,
  isAuthRequiredError,
  getTurnstileSiteKey,
  loginAccount,
  logoutAccount,
  openAttachment,
  registerAccount,
  requestCloudAi,
  disconnectGoogleCalendar as disconnectGoogleCalendarApi,
  listGoogleCalendarEvents,
  startGoogleCalendarOAuth,
  subscribeSyncStatus,
  setSyncMode,
  setSyncConflictPolicy,
} from "./lib/storage.js";
import { createDataSession } from "./lib/dataSession.js";
import { useDesktopStickies } from "./lib/useDesktopStickies.js";
import { createTombstone, missingSyncRecords } from "./lib/syncModel.js";
import { createDataExport, downloadDataExport, validateDataImport } from "./lib/dataPortability.js";
import { runClientDiagnostics } from "./lib/diagnostics.js";
import { ToolsLibraryPanel } from "./components/ToolsLibraryPanel.jsx";
import { SyncStatusIndicator } from "./components/SyncStatusIndicator.jsx";
import { RemindersPanel } from "./components/RemindersPanel.jsx";
import { WeComConnectionPanel, useWeComSync } from "./components/WeComConnectionPanel.jsx";
import { getReminderRuntime } from "./lib/reminderStore.js";

const filterOptions = [
  { value: "active", label: "未完成" },
  { value: "all", label: "全部" },
  { value: "todo", label: "待办" },
  { value: "doing", label: "进行中" },
  { value: "waiting", label: "等待他人" },
  { value: "pending_acceptance", label: "待验收" },
  { value: "deferred", label: "已延期" },
  { value: "overdue", label: "已逾期" },
  { value: "done", label: "已完成" },
];

const activeTaskBoardStatuses = ["todo", "doing", "waiting", "pending_acceptance"];

const DONE_TASKS_PAGE_SIZE = 10;

const sourceOptions = [
  { value: "手动录入", label: "手动录入" },
  { value: "快捷键速记", label: "快捷键速记" },
  { value: "手机速记", label: "手机速记" },
  { value: "微信粘贴", label: "微信粘贴" },
  { value: "拖拽文本", label: "拖拽文本" },
];

const ownerOptions = [
  { value: "自己", label: "自己" },
  { value: "同事", label: "同事" },
  { value: "客户", label: "客户" },
];

const viewOptions = [
  { value: "tasks", label: "任务看板", icon: ClipboardList },
  { value: "assistant", label: "AI工作台", icon: MessageSquareText },
  { value: "memory", label: "长期记忆", icon: Wand2 },
  { value: "vault", label: "安全速记", icon: ShieldCheck },
  { value: "report", label: "工作日报", icon: FileText },
  { value: "notebook", label: "笔记本", icon: BookOpen },
  { value: "tools", label: "工具库", icon: ListChecks },
  { value: "connections", label: "外部连接", icon: ExternalLink },
  { value: "split", label: "任务与速记分屏", icon: Columns2 },
];

const assistantIntentIcons = {
  help: HelpCircle,
  risk: AlertTriangle,
  focus: Target,
  tomorrow: CalendarClock,
  schedule: CalendarClock,
};

const assistantQuestionPresets = [
  "今天还有什么没完成？",
  "本周最重要的事情是什么？",
  "等待他人的事情有哪些？",
  "王总的事情进展如何？",
  "长期没推进的任务有哪些？",
];

const cloudSyncAvailable = Boolean(import.meta.env.VITE_SHERLLY_API_URL);
const turnstileSiteKey = getTurnstileSiteKey();
const REMINDER_ALERT_AUTO_DISMISS_MS = 5000;
const CLOCK_TICK_MS = 60 * 1000;
const VAULT_UNLOCK_TTL_MS = 2 * 60 * 1000;
const visibleUpdateStates = new Set(["available", "downloading", "downloaded", "installing", "error"]);
const imageMimeExtensions = {
  "image/apng": "apng",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/svg+xml": "svg",
  "image/webp": "webp",
};

function withCurrentOption(options, value) {
  const cleanValue = String(value || "").trim();

  if (!cleanValue || options.some((option) => option.value === cleanValue)) {
    return options;
  }

  return [...options, { value: cleanValue, label: `${cleanValue}（旧值）` }];
}

function normalizeUpdateStatus(status = {}) {
  const progress = Number.parseInt(status.progress || 0, 10);

  return {
    state: status.state || "idle",
    message: status.message || "",
    currentVersion: status.currentVersion || "",
    latestVersion: status.latestVersion || status.info?.version || "",
    progress: Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : 0,
    isPackaged: Boolean(status.isPackaged),
  };
}

function getUpdateDismissKey(status) {
  return [status.state, status.latestVersion, status.message].filter(Boolean).join(":");
}

function shouldShowUpdateStatus(status, dismissedKey) {
  if (!visibleUpdateStates.has(status.state)) {
    return false;
  }

  if (["downloading", "downloaded", "installing"].includes(status.state)) {
    return true;
  }

  return getUpdateDismissKey(status) !== dismissedKey;
}

function getPrioritySortValue(priority) {
  return { high: 0, normal: 1, low: 2 }[priority] ?? 1;
}

function getDueTime(task) {
  const dueTime = task?.dueAt ? new Date(task.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
  return Number.isFinite(dueTime) ? dueTime : Number.MAX_SAFE_INTEGER;
}

function sortTasksByFocus(left, right) {
  return getPrioritySortValue(left.priority) - getPrioritySortValue(right.priority) || getDueTime(left) - getDueTime(right);
}

function getEndOfLocalDay(value = new Date()) {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

function getMobileFocusTasks(tasks, now = new Date()) {
  const dayEndTime = getEndOfLocalDay(now).getTime();

  return tasks
    .filter((task) => isActiveTask(task))
    .filter((task) => {
      const dueTime = getDueTime(task);
      const dailyProgress = getDailyProgress(task, now);

      return dueTime <= dayEndTime || task.priority === "high" || dailyProgress.isScheduled;
    })
    .sort(sortTasksByFocus)
    .slice(0, 8);
}

function escapeIcsText(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function formatIcsDate(value) {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function createTaskCalendarText(task) {
  const reminderWindow = getTaskReminderWindow(task);
  const start = new Date(reminderWindow.reminderStartAt || task.dueAt);
  const end = reminderWindow.reminderEndAt
    ? new Date(reminderWindow.reminderEndAt)
    : new Date(start.getTime() + 30 * 60 * 1000);
  const reminderMinutes = getReminderIntervalMinutes(task);
  const uid = `${task.id || Date.now()}@sherlly-assistant`;
  const description = [task.note, task.owner ? `负责人：${task.owner}` : "", task.source ? `来源：${task.source}` : ""]
    .filter(Boolean)
    .join("\n");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sherlly Assistant//Task Reminder//ZH-CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(uid)}`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    `SUMMARY:${escapeIcsText(task.title)}`,
    `DESCRIPTION:${escapeIcsText(description || task.title)}`,
    "BEGIN:VALARM",
    `TRIGGER:-PT${reminderMinutes}M`,
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`${task.title}，提前${reminderMinutes}分钟提醒`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function getSafeFilename(value) {
  return (
    String(value || "sherlly-task")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, "-")
      .slice(0, 48) || "sherlly-task"
  );
}

function formatReminderWindow(task) {
  const reminderWindow = getTaskReminderWindow(task);

  if (!reminderWindow.reminderStartAt || !reminderWindow.reminderEndAt) {
    return "";
  }

  return `${formatDateTime(reminderWindow.reminderStartAt)} - ${formatDateTime(reminderWindow.reminderEndAt)}`;
}

function taskToDraft(task) {
  const tags = Array.isArray(task.tags) ? task.tags : [];
  const reminderWindow = getTaskReminderWindow(task);

  return {
    title: task.title || "",
    source: task.source || "手动录入",
    owner: task.owner || "",
    workDomain: task.workDomain || "",
    dueAt: toDateTimeInputValue(task.dueAt),
    reminderStartAt: toDateTimeInputValue(reminderWindow.reminderStartAt),
    reminderEndAt: toDateTimeInputValue(reminderWindow.reminderEndAt),
    dailyTarget: normalizeDailyTarget(task.dailyTarget),
    dailySlotValues: normalizeDailySlots(task.dailySlots, task.dailyTarget),
    ...normalizeTaskRepeat(task),
    launchAction: normalizeLaunchAction(task.launchAction),
    priority: task.priority || "normal",
    status: task.status || "todo",
    waitingFor: task.waitingFor || "",
    followUpAt: toDateTimeInputValue(task.followUpAt),
    followUpNote: task.followUpNote || "",
    followUpDraft: task.followUpDraft || "",
    tags: tags.join(" "),
    note: task.note || "",
    attachments: normalizeAttachments(task.attachments),
  };
}

function taskToCopyDraft(task) {
  return {
    ...taskToDraft(task),
    status: "todo",
    attachments: normalizeAttachments(task.attachments).map((attachment) => ({
      ...attachment,
      id: createId("attachment"),
    })),
  };
}

function getVaultFtpClientPath(settings) {
  return String(settings?.ftpClientPath || "").trim() || DEFAULT_FTP_CLIENT_PATH;
}

function isFtpVaultTarget(item, url) {
  return item?.category === "ftp" || /^(ftp|sftp):\/\//i.test(String(url || "").trim());
}

function getVaultBrowserUrl(url) {
  const target = String(url || "").trim();

  if (!target || /^[a-z][a-z\d+.-]*:/i.test(target)) {
    return target;
  }

  return `https://${target}`;
}

const actionTargets = {
  url: { label: "网址", placeholder: "https://example.com" },
  path: { label: "文件或文件夹路径", placeholder: "例如：D:\\合同" },
  vscode: { label: "项目目录", placeholder: "例如：D:\\项目\\网站" },
  command: { label: "软件命令", placeholder: "例如：notepad" },
};

function TaskSettingsGroup({ title, summary, detailsRef, children }) {
  return (
    <details className="settings-group" name="task-settings-section" ref={detailsRef}>
      <summary>
        <span>{title}</span>
        <span className="settings-summary" title={summary}>{summary}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="settings-content">{children}</div>
    </details>
  );
}

function App() {
  const [data, displayData] = useState(initialData);
  const [desktopSession, setDesktopSession] = useState({ accountId: null, key: null });
  const reminderRuntime = useMemo(() => getReminderRuntime(window.sherlly), []);
  const [syncMode, setSyncModeState] = useState(() => getSyncMode());
  const [syncConflictPolicy, setSyncConflictPolicyState] = useState(() => getSyncConflictPolicy());
  const cloudSyncEnabled = cloudSyncAvailable && syncMode === "cloud";
  const [account, setAccount] = useState(() => (cloudSyncEnabled ? getStoredAccount() : null));
  const [authMode, setAuthMode] = useState("login");
  const [authDraft, setAuthDraft] = useState({ username: "", password: "", displayName: "" });
  const [authError, setAuthError] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [reminderRuntimeError, setReminderRuntimeError] = useState("");
  const [syncStatus, setSyncStatus] = useState(() => getSyncStatus(account?.id));
  const [googleCalendarStatus, setGoogleCalendarStatus] = useState({ connected: false, scope: "", updatedAt: "" });
  const [googleCalendarEvents, setGoogleCalendarEvents] = useState([]);
  const [googleCalendarMessage, setGoogleCalendarMessage] = useState("");
  const [isGoogleCalendarBusy, setIsGoogleCalendarBusy] = useState(false);
  const [portabilityStatus, setPortabilityStatus] = useState({ type: "", message: "" });
  const [importPreview, setImportPreview] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [cloudAiSummary, setCloudAiSummary] = useState(null);
  const [passwordDraft, setPasswordDraft] = useState({ currentPassword: "", nextPassword: "", confirmPassword: "" });
  const [passwordStatus, setPasswordStatus] = useState({ type: "", message: "" });
  const [isPasswordSaving, setIsPasswordSaving] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState(() => ({ currentPassword: "", nextUsername: account?.username || "" }));
  const [usernameStatus, setUsernameStatus] = useState({ type: "", message: "" });
  const [isUsernameSaving, setIsUsernameSaving] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(() => ({ currentPassword: "", nextDisplayName: account?.displayName || "" }));
  const [displayNameStatus, setDisplayNameStatus] = useState({ type: "", message: "" });
  const [isDisplayNameSaving, setIsDisplayNameSaving] = useState(false);
  const [draft, setDraft] = useState(emptyTaskDraft);
  const [editingId, setEditingId] = useState("");
  const [vaultDraft, setVaultDraft] = useState(createEmptyVaultDraft);
  const [vaultEditingId, setVaultEditingId] = useState("");
  const [vaultMasterPassword, setVaultMasterPassword] = useState("");
  const [vaultSearchQuery, setVaultSearchQuery] = useState("");
  const [vaultCategoryFilter, setVaultCategoryFilter] = useState("all");
  const [vaultUnlockedItems, setVaultUnlockedItems] = useState({});
  const [vaultStatus, setVaultStatus] = useState({ type: "", message: "" });
  const [wechatText, setWechatText] = useState("");
  const [activeView, setActiveView] = useState("tasks");
  const [splitRatio, setSplitRatio] = useState(0.58);
  const [assistantQuestion, setAssistantQuestion] = useState(assistantQuestionPresets[0]);
  const [assistantDraftQuestion, setAssistantDraftQuestion] = useState(assistantQuestionPresets[0]);
  const [taskFilter, setTaskFilter] = useState("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [doneTasksPage, setDoneTasksPage] = useState(1);
  const [logRange, setLogRange] = useState("today");
  const [reminderAlerts, setReminderAlerts] = useState([]);
  const [attachmentPreview, setAttachmentPreview] = useState(null);
  const [selectedNoteId, setSelectedNoteId] = useState("");
  const [detailTaskId, setDetailTaskId] = useState("");
  const [isLoaded, setIsLoaded] = useState(false);
  const [isDraggingText, setIsDraggingText] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(() => normalizeUpdateStatus());
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState("");
  const [isUpdateActionPending, setIsUpdateActionPending] = useState(false);
  const [isPageRefreshing, setIsPageRefreshing] = useState(false);
  const [pageRefreshError, setPageRefreshError] = useState("");
  const [mobileQuickText, setMobileQuickText] = useState("");
  const [mobileCaptureStatus, setMobileCaptureStatus] = useState("");
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [isViewTransitioning, setIsViewTransitioning] = useState(false);
  const prevActiveViewRef = useRef("tasks");
  const dataSessionRef = useRef(null);
  const pageRefreshPendingRef = useRef(false);
  const taskSettingsRef = useRef(null);
  const followUpSettingsRef = useRef(null);
  const titleInputRef = useRef(null);
  const reminderAlertTimersRef = useRef(new Map());
  const speechRecognitionRef = useRef(null);
  const dailySlotReminderKeysRef = useRef(new Set());
  const vaultUnlockTimersRef = useRef(new Map());

  useEffect(() => {
    setSyncStatus(getSyncStatus(account?.id));
    return subscribeSyncStatus(setSyncStatus);
  }, [account?.id]);

  useEffect(() => {
    if (!isLoaded || (cloudSyncEnabled && !account)) {
      return;
    }

    let isCancelled = false;
    reminderRuntime.syncReminders(data.reminders)
      .then(() => {
        if (!isCancelled) setReminderRuntimeError("");
      })
      .catch((error) => {
        console.error(error);
        if (!isCancelled) setReminderRuntimeError("提醒已保存，但本机闹钟更新失败，请重新打开应用。");
      });

    return () => {
      isCancelled = true;
    };
  }, [account, data.reminders, isLoaded, reminderRuntime]);

  useEffect(() => {
    if (!cloudSyncEnabled || !account || activeView !== "connections") {
      return;
    }

    syncGoogleCalendarStatus();
  }, [account?.id, activeView]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("google_oauth");
    const code = params.get("google_oauth_code");

    if (!result) {
      return;
    }

    setActiveView("connections");
    setGoogleCalendarMessage(result === "success"
      ? "Google Calendar 已连接，可读取未来 7 天的会议预览。"
      : `Google Calendar 连接失败：${code || "未知错误"}`);
    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.hash}`);
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentTime(new Date()), CLOCK_TICK_MS);

    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (activeView !== prevActiveViewRef.current) {
      prevActiveViewRef.current = activeView;
      setIsViewTransitioning(true);
      const timeoutId = window.setTimeout(() => setIsViewTransitioning(false), 100);
      return () => window.clearTimeout(timeoutId);
    }
  }, [activeView]);

  function handleSyncError(error) {
    if (isAuthRequiredError(error)) {
      setAccount(null);
      setAuthError(error.message || "请重新登录 Sherlly 账号");
      setSyncError("");
    } else {
      setSyncError(error.message || "同步失败，请稍后重试");
    }
  }

  function retryCloudSync() {
    const session = dataSessionRef.current;
    if (!session) return;
    setSyncError("正在读取云端数据…");
    session.refresh().then(() => {
      if (dataSessionRef.current === session) setSyncError("");
    }).catch((error) => {
      if (dataSessionRef.current === session) handleSyncError(error);
    });
  }

  function handleSyncModeChange(nextMode) {
    if (nextMode === syncMode) return;
    if (nextMode === "local" && account && !window.confirm("切换为仅本地后，新修改不会上传云端。确定切换吗？")) {
      return;
    }

    const mode = setSyncMode(nextMode);
    setSyncModeState(mode);
    setSyncError("");
    setSyncStatus(getSyncStatus(mode === "cloud" ? account?.id : "guest"));
    setAccount(mode === "cloud" ? getStoredAccount() : null);
  }

  function handleSyncConflictPolicyChange(nextPolicy) {
    if (nextPolicy === syncConflictPolicy) {
      if (syncError && syncError !== "正在读取云端数据…") retryCloudSync();
      return;
    }
    const confirmation = nextPolicy === "local-wins"
      ? "下次同步时，本机数据可能覆盖云端同一条数据。确定使用“本地覆盖云端”吗？"
      : nextPolicy === "cloud-wins"
        ? "下次同步时，云端数据可能覆盖本机待同步数据。确定使用“云端覆盖本地”吗？"
        : "恢复按更新时间自动合并冲突，确定继续吗？";
    if (!window.confirm(confirmation)) return;

    const policy = setSyncConflictPolicy(nextPolicy);
    setSyncConflictPolicyState(policy);
    setSyncStatus((previous) => ({
      ...previous,
      message: "冲突处理策略已更新，正在重试同步",
    }));

    const session = dataSessionRef.current;
    if (!session) return;
    setSyncError("正在读取云端数据…");
    session.refresh().then(() => {
      if (dataSessionRef.current === session) setSyncError("");
    }).catch((error) => {
      if (dataSessionRef.current === session) handleSyncError(error);
    });
  }

  async function refreshPage() {
    if (pageRefreshPendingRef.current) return;
    const session = dataSessionRef.current;
    if (!session) return;
    pageRefreshPendingRef.current = true;
    setIsPageRefreshing(true);
    setPageRefreshError("");
    try {
      await session.persist();
      if (dataSessionRef.current !== session) return;
      window.location.reload();
    } catch (error) {
      if (dataSessionRef.current === session) {
        setPageRefreshError(`页面未刷新：${error.message || "数据保存失败，请稍后重试"}`);
      }
    } finally {
      pageRefreshPendingRef.current = false;
      setIsPageRefreshing(false);
    }
  }

  function setData(update) {
    const session = dataSessionRef.current;
    session?.edit(update).catch((error) => {
      if (dataSessionRef.current === session) handleSyncError(error);
    });
  }

  useEffect(() => {
    for (const timer of vaultUnlockTimersRef.current.values()) window.clearTimeout(timer);
    vaultUnlockTimersRef.current.clear();
    setVaultUnlockedItems({});
    setVaultMasterPassword("");
  }, [account?.id]);

  useDesktopStickies({
    data,
    ready: isLoaded && (!cloudSyncEnabled || Boolean(account)) && desktopSession.accountId === (account?.id || "guest"),
    scope: desktopSession.key,
    message: cloudSyncEnabled && !account ? "请打开主窗口登录" : syncError,
    sessionRef: dataSessionRef,
    onError: handleSyncError,
    onNavigate({ view, taskId }) {
      setActiveView(view === "vault" ? "vault" : "tasks");
      setDetailTaskId(taskId || "");
    },
    onHide() {
      for (const timer of vaultUnlockTimersRef.current.values()) window.clearTimeout(timer);
      vaultUnlockTimersRef.current.clear();
      setVaultUnlockedItems({});
      setVaultMasterPassword("");
    },
  });

  useWeComSync({
    accountId: account?.id,
    cloudEnabled: cloudSyncEnabled,
    refreshData: () => dataSessionRef.current?.refresh(),
    onError: handleSyncError,
  });

  useEffect(() => {
    const scope = account?.id || "guest";
    const cachedSnapshot = loadDataSnapshot(scope);
    if (cachedSnapshot) {
      displayData(cachedSnapshot.data);
      setIsLoaded(true);
    } else {
      displayData(initialData);
      setIsLoaded(false);
    }
    setSyncError(cloudSyncEnabled && account && !cachedSnapshot ? "已登录，点击“刷新数据”读取云端数据" : "");
    if (cloudSyncEnabled && !account) return;
    const desktopKey = createId("desktop");
    const session = createDataSession({
      load: (options) => loadAppData(scope, options),
      save: (next, revision) => saveAppData(next, scope, revision),
      isSame: isSameData,
      initial: cachedSnapshot,
      display(next) {
        displayData(next);
        setDesktopSession((previous) => previous.key === desktopKey ? previous : { accountId: scope, key: desktopKey });
        setIsLoaded(true);
      },
    });
    dataSessionRef.current = session;
    retryCloudSync();
    return () => {
      session.close();
      dataSessionRef.current = null;
    };
  }, [account?.id, cloudSyncEnabled]);

  async function saveRecurringReminder(draft) {
    const now = new Date().toISOString();
    const id = draft?.id || createId("reminder");

    setData((current) => {
      const existing = current.reminders.find((reminder) => reminder.id === id);
      const reminder = {
        id,
        title: String(draft?.title || "").trim(),
        time: String(draft?.time || ""),
        days: [...new Set(Array.isArray(draft?.days) ? draft.days : [])].sort((left, right) => left - right),
        enabled: draft?.enabled !== false,
        repeatEnabled: typeof draft?.repeatEnabled === "boolean" ? draft.repeatEnabled : existing?.repeatEnabled !== false,
        repeatMinutes: 5,
        completedDate: typeof draft?.completedDate === "string" ? draft.completedDate : existing?.completedDate || "",
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      return {
        ...current,
        reminders: existing
          ? current.reminders.map((item) => item.id === id ? reminder : item)
          : [...current.reminders, reminder],
      };
    });

    await reminderRuntime.requestPermission();
  }

  function deleteRecurringReminder(reminderId) {
    setData((current) => {
      if (!current.reminders.some((reminder) => reminder.id === reminderId)) {
        return current;
      }

      return {
        ...current,
        reminders: current.reminders.filter((reminder) => reminder.id !== reminderId),
        tombstones: [
          ...current.tombstones,
          createTombstone("reminders", reminderId, getSyncDeviceId()),
        ],
      };
    });
  }

  async function exportAccountData() {
    try {
      const exportDocument = await createDataExport(data, {
        revision: syncStatus.revision,
        deviceId: getSyncDeviceId(),
        appVersion: "3.1.3",
      });
      downloadDataExport(exportDocument, `sherlly-data-${new Date().toISOString().slice(0, 10)}.json`);
      setPortabilityStatus({ type: "success", message: "数据已导出；本机附件仅保留路径引用。" });
    } catch (error) {
      setPortabilityStatus({ type: "error", message: error.message || "数据导出失败" });
    }
  }

  async function handleDataImport(event) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    try {
      const parsed = JSON.parse(await file.text());
      const preview = await validateDataImport(parsed);
      setImportPreview(preview);
      setPortabilityStatus({ type: "success", message: "文件校验通过，请选择合并或替换。" });
    } catch (error) {
      setImportPreview(null);
      setPortabilityStatus({ type: "error", message: error.message || "导入文件无效" });
    }
  }

  async function applyDataImport(mode) {
    if (!importPreview) {
      return;
    }

    if (mode === "replace" && !window.confirm("替换会覆盖当前业务数据，并先创建云端备份。确定继续吗？")) {
      return;
    }

    const nextData = mode === "merge" ? mergeData(data, importPreview.envelope.data) : importPreview.envelope.data;
    try {
      const session = dataSessionRef.current;
      if (!isLoaded || !session) throw new Error("请先加载账号数据再导入");
      const deletions = mode === "replace" ? missingSyncRecords(data, nextData) : [];
      const replacement = deletions.length ? {
        ...nextData,
        tombstones: [...nextData.tombstones, ...deletions.map(({ entityType, entityId }) =>
          createTombstone(entityType, entityId, getSyncDeviceId()))],
      } : nextData;
      const result = await session.edit(replacement);
      if (result?.pending) throw new Error("导入数据已保存在本机，等待云端同步");
      setImportPreview(null);
      setPortabilityStatus({ type: "success", message: mode === "merge" ? "数据已合并并保存。" : "数据已替换并保存，原数据已进入备份。" });
    } catch (error) {
      setPortabilityStatus({ type: "error", message: error.message || "导入保存失败，当前数据仍保留在页面中。" });
    }
  }

  async function handleRunDiagnostics() {
    try {
      setDiagnostics(await runClientDiagnostics(syncStatus));
    } catch (error) {
      setPortabilityStatus({ type: "error", message: error.message || "诊断失败" });
    }
  }

  useEffect(() => {
    const handleQuickCapture = () => activateQuickCapture("快捷键速记");
    const handleKeyDown = (event) => {
      const key = event.key.toLowerCase();

      if ((event.ctrlKey || event.metaKey) && event.altKey && key === "s") {
        event.preventDefault();
        handleQuickCapture();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    const unsubscribeQuickCapture = window.sherlly?.onQuickCapture?.(handleQuickCapture);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      unsubscribeQuickCapture?.();
    };
  }, [editingId]);

  useEffect(() => {
    const unsubscribeClipboardCapture = window.sherlly?.onClipboardCaptured?.((payload) => {
      const { candidates, vaultCandidates } = createClipboardCandidates(payload || {});

      if (candidates.length === 0 && vaultCandidates.length === 0) {
        if (payload?.imageTooLarge) {
          notifyWithFallback({
            title: "剪贴板图片过大",
            body: "图片超过 2MB 限制，未能加入候选，请手动截图缩小后重试。",
            sound: false,
            flash: false,
          });
        }
        return;
      }

      setData((current) => ({
        ...current,
        candidates: [...candidates, ...current.candidates],
        vaultCandidates: [...vaultCandidates, ...current.vaultCandidates],
      }));
      notifyWithFallback({
        title: "已捕获剪贴板内容",
        body: `新增 ${candidates.length} 条候选待确认${payload?.imageTooLarge ? "（图片超限已跳过）" : ""}。`,
        sound: false,
        flash: false,
      });
    });

    return () => {
      unsubscribeClipboardCapture?.();
    };
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    window.sherlly?.setClipboardCapture?.(Boolean(data.settings.clipboardCaptureEnabled));
  }, [isLoaded, data.settings.clipboardCaptureEnabled]);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    const checkReminders = () => {
      const now = new Date();
      const remindedTaskIds = [];
      const remindedFollowUpTaskIds = [];
      const remindedCandidateIds = [];
      const dailySlotRemindersByTaskId = new Map();
      const reactivatedTasksById = new Map();
      const tasksForCheck = data.tasks.map((task) => {
        if (!shouldReactivateRecurringTask(task, now)) {
          return task;
        }

        const reactivatedTask = {
          ...task,
          status: "todo",
          completedAt: "",
          updatedAt: now.toISOString(),
        };
        reactivatedTasksById.set(task.id, reactivatedTask);
        return reactivatedTask;
      });

      for (const task of tasksForCheck) {
        if (shouldRemindTask(task, now)) {
          const reminderWindowLabel = formatReminderWindow(task);
          remindedTaskIds.push(task.id);
          notifyWithFallback({
            id: `task_${task.id}_${now.getTime()}`,
            title: `${getPriorityMeta(task.priority).label}提醒`,
            body: `${task.title} · ${reminderWindowLabel || formatDateTime(task.dueAt)}`,
            sound: data.settings.soundEnabled,
            flash: true,
          });
        }

        if (shouldRemindFollowUp(task, now)) {
          remindedFollowUpTaskIds.push(task.id);
          notifyWithFallback({
            id: `follow_up_${task.id}_${now.getTime()}`,
            title: "该跟进了",
            body: `${task.title}${task.waitingFor ? ` · 等待${task.waitingFor}` : ""} · 可生成催办草稿`,
            sound: data.settings.soundEnabled,
            flash: true,
          });
        }

        const pendingSlotReminder = getPendingDailySlotReminder(task, now);

        if (!pendingSlotReminder) {
          continue;
        }

        const reminderKey = getDailySlotReminderKey(task, pendingSlotReminder, now);

        if (dailySlotReminderKeysRef.current.has(reminderKey)) {
          continue;
        }

        const reminderRecord = createDailySlotReminderRecord(task, pendingSlotReminder, now);
        dailySlotReminderKeysRef.current.add(reminderKey);
        dailySlotRemindersByTaskId.set(task.id, {
          record: reminderRecord,
        });
        notifyWithFallback({
          id: `daily_slot_${task.id}_${pendingSlotReminder.value}_${now.getTime()}`,
          title: `${pendingSlotReminder.label}任务提醒`,
          body: `${task.title} · 该完成这一次了`,
          sound: data.settings.soundEnabled,
          flash: true,
        });
      }

      for (const candidate of data.candidates) {
        if (shouldRemindCandidate(candidate, now)) {
          remindedCandidateIds.push(candidate.id);
          notifyWithFallback({
            id: `candidate_${candidate.id}_${now.getTime()}`,
            title: "发现可能遗漏的事项",
            body: candidate.text,
            sound: data.settings.soundEnabled,
            flash: true,
          });
        }
      }

      if (reactivatedTasksById.size === 0 && remindedTaskIds.length === 0 && remindedFollowUpTaskIds.length === 0 && remindedCandidateIds.length === 0 && dailySlotRemindersByTaskId.size === 0) {
        return;
      }

      setData((current) => ({
        ...current,
        tasks: current.tasks.map((task) => {
          const reactivatedTask = reactivatedTasksById.get(task.id);
          const dailySlotReminder = dailySlotRemindersByTaskId.get(task.id);
          const taskWithDueReminder = remindedTaskIds.includes(task.id)
            ? { ...(reactivatedTask || task), lastRemindedAt: now.toISOString() }
            : reactivatedTask || task;
          const taskWithFollowUpReminder = remindedFollowUpTaskIds.includes(task.id)
            ? { ...taskWithDueReminder, lastFollowUpRemindedAt: now.toISOString() }
            : taskWithDueReminder;

          if (!dailySlotReminder) {
            return taskWithFollowUpReminder;
          }

          return {
            ...taskWithFollowUpReminder,
            dailySlotReminderRecords: normalizeDailySlotReminderRecords([
              ...(Array.isArray(taskWithDueReminder.dailySlotReminderRecords)
                ? taskWithDueReminder.dailySlotReminderRecords
                : []),
              dailySlotReminder.record,
            ]),
            updatedAt: now.toISOString(),
          };
        }),
        logs: reactivatedTasksById.size > 0
          ? [
              ...current.logs,
              ...[...reactivatedTasksById.values()].map((task) =>
                createLog("恢复周期任务", task, "到达新的周期日期，已自动恢复为待办", now),
              ),
            ]
          : current.logs,
        candidates: current.candidates.map((candidate) =>
          remindedCandidateIds.includes(candidate.id)
            ? { ...candidate, remindedAt: now.toISOString() }
            : candidate,
        ),
      }));
    };

    checkReminders();
    const intervalId = window.setInterval(checkReminders, 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [data, isLoaded]);

  useEffect(() => {
    if (!attachmentPreview) {
      return;
    }

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setAttachmentPreview(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [attachmentPreview]);

  useEffect(() => {
    return () => {
      for (const timerId of reminderAlertTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }

      reminderAlertTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    setDetailTaskId("");
    setAttachmentPreview(null);
  }, [activeView]);

  useEffect(() => {
    const activeAlertIds = new Set(reminderAlerts.map((alert) => alert.id));

    for (const [alertId, timerId] of reminderAlertTimersRef.current.entries()) {
      if (activeAlertIds.has(alertId)) {
        continue;
      }

      window.clearTimeout(timerId);
      reminderAlertTimersRef.current.delete(alertId);
    }

    for (const alert of reminderAlerts) {
      if (reminderAlertTimersRef.current.has(alert.id)) {
        continue;
      }

      const timerId = window.setTimeout(() => {
        reminderAlertTimersRef.current.delete(alert.id);
        setReminderAlerts((current) => current.filter((item) => item.id !== alert.id));
      }, REMINDER_ALERT_AUTO_DISMISS_MS);

      reminderAlertTimersRef.current.set(alert.id, timerId);
    }
  }, [reminderAlerts]);

  useEffect(() => {
    if (!detailTaskId || attachmentPreview) {
      return;
    }

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setDetailTaskId("");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [attachmentPreview, detailTaskId]);

  useEffect(() => {
    if (!window.sherlly?.onUpdateStatus) {
      return undefined;
    }

    let isCancelled = false;
    const applyUpdateStatus = (status) => {
      if (!isCancelled) {
        setUpdateStatus(normalizeUpdateStatus(status));
      }
    };

    window.sherlly.getUpdateStatus?.().then(applyUpdateStatus).catch((error) => console.error(error));
    const unsubscribe = window.sherlly.onUpdateStatus(applyUpdateStatus);
    window.sherlly.checkForUpdates?.().catch((error) => console.error(error));

    return () => {
      isCancelled = true;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      speechRecognitionRef.current?.abort?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      for (const timerId of vaultUnlockTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const taskStats = useMemo(() => {
    const activeTasks = data.tasks.filter(isActiveTask);

    return {
      active: activeTasks.length,
      overdue: activeTasks.filter((task) => isOverdue(task, currentTime)).length,
      waiting: data.tasks.filter((task) => task.status === "waiting").length,
      done: data.tasks.filter((task) => task.status === "done").length,
    };
  }, [currentTime, data.tasks]);

  const filteredTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return data.tasks
      .filter((task) => {
        if (taskFilter === "active") {
          return isActiveTask(task);
        }

        if (taskFilter === "all") {
          return true;
        }

        if (taskFilter === "overdue") {
          return isOverdue(task, currentTime);
        }

        return task.status === taskFilter;
      })
      .filter((task) => {
        if (!query) {
          return true;
        }

        const attachmentText = normalizeAttachments(task.attachments)
          .map((attachment) => attachment.name)
          .join(" ");
        const searchable = [task.title, task.source, task.owner, task.waitingFor, task.followUpNote, task.note, task.tags.join(" "), attachmentText]
          .join(" ")
          .toLowerCase();
        return searchable.includes(query);
      })
      .sort((a, b) => {
        const priorityScore = { high: 0, normal: 1, low: 2 };
        const dueA = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const dueB = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        return priorityScore[a.priority] - priorityScore[b.priority] || dueA - dueB;
      });
  }, [currentTime, data.tasks, searchQuery, taskFilter]);

  const doneTasksPageCount =
    taskFilter === "done" ? Math.max(1, Math.ceil(filteredTasks.length / DONE_TASKS_PAGE_SIZE)) : 1;
  const currentDoneTasksPage = Math.min(doneTasksPage, doneTasksPageCount);
  const visibleTasks = useMemo(() => {
    if (taskFilter !== "done") {
      return filteredTasks;
    }

    const pageStart = (currentDoneTasksPage - 1) * DONE_TASKS_PAGE_SIZE;
    return filteredTasks.slice(pageStart, pageStart + DONE_TASKS_PAGE_SIZE);
  }, [currentDoneTasksPage, filteredTasks, taskFilter]);

  const taskBoardStatuses = useMemo(() => {
    if (taskFilter === "active") {
      return taskStatuses.filter((status) => activeTaskBoardStatuses.includes(status.value));
    }

    if (taskFilter === "all") {
      return taskStatuses;
    }

    if (taskFilter === "overdue") {
      return [{ value: "overdue", label: "已逾期" }];
    }

    return taskStatuses.filter((status) => status.value === taskFilter);
  }, [taskFilter]);

  const tasksByBoardStatus = useMemo(() => {
    const grouped = new Map(taskBoardStatuses.map((status) => [status.value, []]));

    if (grouped.has("overdue")) {
      grouped.set("overdue", visibleTasks);
      return grouped;
    }

    visibleTasks.forEach((task) => {
      if (grouped.has(task.status)) {
        grouped.get(task.status).push(task);
      }
    });

    return grouped;
  }, [taskBoardStatuses, visibleTasks]);

  useEffect(() => {
    setDoneTasksPage(1);
  }, [searchQuery, taskFilter]);

  useEffect(() => {
    setDoneTasksPage((currentPage) => Math.min(currentPage, doneTasksPageCount));
  }, [doneTasksPageCount]);

  const vaultItems = useMemo(() => normalizeVaultItems(data.vaultItems), [data.vaultItems]);
  const filteredVaultItems = useMemo(() => {
    const query = vaultSearchQuery.trim().toLowerCase();

    return vaultItems
      .filter((item) => vaultCategoryFilter === "all" || item.category === vaultCategoryFilter)
      .filter((item) => {
        if (!query) {
          return true;
        }

        return [item.title, item.usernameHint, item.category, ...(Array.isArray(item.tags) ? item.tags : [])]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  }, [vaultCategoryFilter, vaultItems, vaultSearchQuery]);
  const vaultStats = useMemo(
    () => ({
      total: vaultItems.length,
      unlocked: Object.keys(vaultUnlockedItems).length,
    }),
    [vaultItems.length, vaultUnlockedItems],
  );

  const visibleLogs = useMemo(
    () => filterLogsByRange(data.logs, logRange, currentTime).slice().reverse(),
    [currentTime, data.logs, logRange],
  );

  const dailyReport = useMemo(
    () => activeView === "report" ? createDailyReport(data.tasks, data.logs, logRange, currentTime) : null,
    [activeView, currentTime, data.logs, data.tasks, logRange],
  );
  const aiWorkspaceAnswer = useMemo(
    () => {
      if (activeView !== "assistant") return null;
      const localAnswer = createAiWorkspaceAnswer(data.tasks, data.logs, assistantQuestion, currentTime);

      if (cloudAiSummary?.question !== assistantQuestion || !cloudAiSummary.answer) {
        return localAnswer;
      }

      return {
        ...localAnswer,
        label: "Workers AI",
        title: "云端辅助分析",
        summary: cloudAiSummary.answer,
        isFallback: false,
      };
    },
    [activeView, assistantQuestion, cloudAiSummary, currentTime, data.logs, data.tasks],
  );
  const workMemoryLibrary = useMemo(
    () => activeView === "memory" ? createWorkMemoryLibrary(data.tasks, currentTime) : null,
    [activeView, currentTime, data.tasks],
  );
  const organizingSuggestions = useMemo(
    () => activeView === "tools" ? createTaskOrganizingSuggestions(data.tasks, currentTime) : null,
    [activeView, currentTime, data.tasks],
  );
  const scheduleSuggestions = useMemo(
    () => ["tasks", "split"].includes(activeView)
      ? createScheduleSuggestions(data.tasks, data.habits, currentTime)
      : null,
    [activeView, currentTime, data.habits, data.tasks],
  );
  const externalConnections = useMemo(
    () => normalizeExternalConnections(data.settings?.externalConnections),
    [data.settings?.externalConnections],
  );
  const mobileFocusTasks = useMemo(
    () => activeView === "tasks" ? getMobileFocusTasks(data.tasks, currentTime) : [],
    [activeView, currentTime, data.tasks],
  );
  const detailTask = useMemo(
    () => data.tasks.find((task) => task.id === detailTaskId) || null,
    [data.tasks, detailTaskId],
  );
  const selectedDraftSlots = useMemo(
    () => normalizeDailySlots(draft.dailySlotValues, draft.dailyTarget),
    [draft.dailySlotValues, draft.dailyTarget],
  );
  const slotLabels = dailySlots.filter((slot) => selectedDraftSlots.includes(slot.value)).map((slot) => slot.label);
  const reminderWindowLabel = [draft.reminderStartAt, draft.reminderEndAt].filter(Boolean).map(formatDateTime).join(" 至 ");
  const draftRepeat = normalizeTaskRepeat(draft);
  const isRepeatingByDate = draftRepeat.repeatMode !== "daily";
  const repeatDateOptions = draftRepeat.repeatMode === "weekly"
    ? repeatWeekDays
    : Array.from({ length: 31 }, (_, index) => ({ value: index + 1, label: String(index + 1) }));
  const repeatDateField = draftRepeat.repeatMode === "weekly" ? "repeatWeekdays" : "repeatMonthDays";
  const scheduleSummary = [
    selectedDraftSlots.length || isRepeatingByDate ? `${formatTaskRepeat(draft)} ${slotLabels.join("、")}`.trim() : "常规计划",
    reminderWindowLabel,
  ].filter(Boolean).join(" · ");
  const followUpSummary = [draft.waitingFor, draft.followUpAt && formatDateTime(draft.followUpAt)].filter(Boolean).join(" · ")
    || (draft.followUpNote || draft.followUpDraft ? "已填写" : "未设置");
  const domainLabel = workDomains.find((item) => item.value === draft.workDomain)?.label;
  const assignmentSummary = [draft.owner, domainLabel].filter(Boolean).join(" · ") || draft.tags || (draft.note ? "有备注" : draft.source);
  const actionLabel = launchActionTypes.find((item) => item.value === draft.launchAction.type)?.label || "不设置";
  const actionTarget = actionTargets[draft.launchAction.type];
  const draftAttachments = useMemo(
    () => normalizeAttachments(draft.attachments),
    [draft.attachments],
  );

  function pushReminderAlert(alert) {
    const createdAt = new Date().toISOString();

    setReminderAlerts((current) =>
      [
        {
          id: alert.id || `alert_${Date.now()}_${Math.random().toString(16).slice(2)}`,
          title: alert.title || "任务提醒",
          body: alert.body || "",
          createdAt,
        },
        ...current,
      ].slice(0, 6),
    );
  }

  function dismissReminderAlert(alertId) {
    const timerId = reminderAlertTimersRef.current.get(alertId);

    if (timerId) {
      window.clearTimeout(timerId);
      reminderAlertTimersRef.current.delete(alertId);
    }

    setReminderAlerts((current) => current.filter((alert) => alert.id !== alertId));
  }

  function dismissUpdateBanner() {
    setDismissedUpdateKey(getUpdateDismissKey(updateStatus));
  }

  async function retryUpdateCheck() {
    if (!window.sherlly?.checkForUpdates) {
      return;
    }

    setIsUpdateActionPending(true);

    try {
      setUpdateStatus((current) => ({
        ...current,
        state: "checking",
        message: "正在检查更新",
      }));
      await window.sherlly.checkForUpdates();
      setDismissedUpdateKey("");
    } catch (error) {
      console.error(error);
      setUpdateStatus((current) => ({
        ...current,
        state: "error",
        message: error.message || "检查更新失败",
      }));
    } finally {
      setIsUpdateActionPending(false);
    }
  }

  async function downloadAndInstallUpdate() {
    if (!window.sherlly?.downloadUpdate) {
      return;
    }

    setIsUpdateActionPending(true);

    try {
      await window.sherlly.downloadUpdate();
      setDismissedUpdateKey("");
    } catch (error) {
      console.error(error);
      setUpdateStatus((current) => ({
        ...current,
        state: "error",
        message: error.message || "下载更新失败",
      }));
    } finally {
      setIsUpdateActionPending(false);
    }
  }

  function notifyWithFallback(payload) {
    pushReminderAlert(payload);
    sendNotification(payload).catch((error) => console.error(error));
  }

  function handleRefresh() {
    refreshPage();
  }

  async function askAssistant(question) {
    const cleanQuestion = String(question || "").trim() || assistantQuestionPresets[0];
    setAssistantDraftQuestion(cleanQuestion);
    setAssistantQuestion(cleanQuestion);

    if (!cloudSyncEnabled || !account) {
      return;
    }

    try {
      const context = JSON.stringify(data.tasks.slice(0, 40).map((task) => ({
        title: task.title,
        owner: task.owner,
        status: task.status,
        priority: task.priority,
        workDomain: task.workDomain,
        dueAt: task.dueAt,
      })));
      const result = await requestCloudAi({ prompt: cleanQuestion, context });
      setCloudAiSummary({ question: cleanQuestion, answer: result.answer });
    } catch (error) {
      if (error.code !== "AI_UNAVAILABLE" && error.status !== 503) {
        console.error(error);
      }
      setCloudAiSummary(null);
    }
  }

  function downloadTaskCalendar(task) {
    const dueTime = task?.dueAt ? new Date(task.dueAt).getTime() : Number.NaN;

    if (!Number.isFinite(dueTime)) {
      setMobileCaptureStatus("这个任务还没有截止时间");
      notifyWithFallback({
        title: "无法添加到日历",
        body: "请先给任务设置截止时间。",
        sound: false,
        flash: false,
      });
      return;
    }

    const blob = new Blob([createTaskCalendarText(task)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${getSafeFilename(task.title)}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMobileCaptureStatus("日历文件已生成");
  }

  function createMobileQuickTask(text) {
    const cleanText = String(text || "").trim();

    if (!cleanText) {
      setMobileCaptureStatus("先输入一条任务");
      return;
    }

    const firstLine = cleanText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    const task = createTask({
      ...emptyTaskDraft,
      title: (firstLine || cleanText).slice(0, 60),
      source: "手机速记",
      note: cleanText,
    });

    setData((current) => ({
      ...current,
      tasks: [task, ...current.tasks],
      logs: [...current.logs, createLog("创建任务", task, "手机速记")],
    }));
    setMobileQuickText("");
    const createdTimeLabel = formatReminderWindow(task) || (task.dueAt ? formatDateTime(task.dueAt) : "");
    setMobileCaptureStatus(createdTimeLabel ? `已创建：${createdTimeLabel}` : "已创建任务");
  }

  function submitMobileQuickTask(event) {
    event.preventDefault();
    createMobileQuickTask(mobileQuickText);
  }

  function getSpeechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  function startMobileVoiceCapture() {
    const SpeechRecognition = getSpeechRecognition();

    if (!SpeechRecognition) {
      setMobileCaptureStatus("当前浏览器不支持语音输入");
      return;
    }

    if (isVoiceListening) {
      speechRecognitionRef.current?.stop?.();
      return;
    }

    const recognition = new SpeechRecognition();
    speechRecognitionRef.current = recognition;
    recognition.lang = "zh-CN";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      setIsVoiceListening(true);
      setMobileCaptureStatus("正在听写");
    };
    recognition.onresult = (event) => {
      const text = Array.from(event.results || [])
        .map((result) => result[0]?.transcript || "")
        .join("")
        .trim();

      if (text) {
        setMobileQuickText((current) => (current.trim() ? `${current.trim()} ${text}` : text));
        setMobileCaptureStatus("语音内容已填入");
      }
    };
    recognition.onerror = (event) => {
      setMobileCaptureStatus(event.error === "not-allowed" ? "需要允许麦克风权限" : "语音输入失败");
    };
    recognition.onend = () => {
      setIsVoiceListening(false);
    };
    recognition.start();
  }

  function completeMobileTask(task) {
    const progress = getDailyProgress(task, currentTime);

    if (progress.isScheduled) {
      completeTaskOnce(task);
      return;
    }

    changeTaskStatus(task, "done");
  }

  function focusTaskTitle() {
    titleInputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    titleInputRef.current?.focus();
  }

  function activateQuickCapture(source = "快捷键速记") {
    setActiveView("tasks");
    setTaskFilter("active");

    if (!editingId) {
      setDraft((current) => ({
        ...current,
        source: current.title || current.note ? current.source : source,
      }));
    }

    window.requestAnimationFrame(focusTaskTitle);
  }

  function hasTextTransfer(event) {
    return Array.from(event.dataTransfer?.types || []).some((type) => type === "text/plain" || type === "text");
  }

  function createDraggedTask(text) {
    const cleanText = String(text || "").trim();

    if (!cleanText) {
      return;
    }

    const firstLine = cleanText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    const task = createTask({
      ...emptyTaskDraft,
      title: (firstLine || cleanText).slice(0, 60),
      source: "拖拽文本",
      note: cleanText,
    });

    setData((current) => ({
      ...current,
      tasks: [task, ...current.tasks],
      logs: [...current.logs, createLog("创建任务", task, "拖拽文本创建任务")],
    }));
  }

  function handleTextDragOver(event) {
    if (!hasTextTransfer(event)) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDraggingText(true);
  }

  function handleTextDragLeave(event) {
    const relatedTarget = event.relatedTarget;

    if (!relatedTarget || !event.currentTarget.contains(relatedTarget)) {
      setIsDraggingText(false);
    }
  }

  function handleTextDrop(event) {
    if (!hasTextTransfer(event)) {
      return;
    }

    event.preventDefault();
    setIsDraggingText(false);
    createDraggedTask(event.dataTransfer.getData("text/plain") || event.dataTransfer.getData("text"));
  }

  function updateDraft(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function appendDraftAttachments(nextAttachments) {
    const normalizedNextAttachments = normalizeAttachments(nextAttachments);

    if (normalizedNextAttachments.length === 0) {
      return;
    }

    setDraft((current) => {
      const currentAttachments = normalizeAttachments(current.attachments);
      const existingPaths = new Set(currentAttachments.map((attachment) => attachment.path));
      const uniqueAttachments = normalizedNextAttachments.filter((attachment) => !existingPaths.has(attachment.path));

      if (uniqueAttachments.length === 0) {
        return current;
      }

      return {
        ...current,
        attachments: [...currentAttachments, ...uniqueAttachments],
      };
    });
  }

  async function addDraftAttachments() {
    const result = await selectAttachments();

    if (!result?.ok) {
      notifyWithFallback({
        title: "无法选择附件",
        body: result?.message || "请在 Electron 桌面端选择本机图片或文件。",
        sound: false,
        flash: false,
      });
      return;
    }

    const nextAttachments = (result.filePaths || []).map((filePath) => createAttachment(filePath));

    if (nextAttachments.length === 0) {
      return;
    }

    appendDraftAttachments(nextAttachments);
  }

  function getClipboardImageFiles(clipboardData) {
    const directFiles = Array.from(clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));

    if (directFiles.length > 0) {
      return directFiles;
    }

    return Array.from(clipboardData?.items || [])
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(String(reader.result || "")));
      reader.addEventListener("error", () => reject(new Error("图片读取失败")));
      reader.readAsDataURL(file);
    });
  }

  function createPastedImageAttachment(dataUrl, file, index, now = new Date()) {
    const extension = imageMimeExtensions[file.type] || "png";
    const fallbackName = `粘贴图片-${now.toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${index + 1}.${extension}`;
    const name = String(file.name || "").trim() || fallbackName;

    return {
      id: createId("attachment"),
      name,
      path: dataUrl,
      type: "image",
      addedAt: now.toISOString(),
    };
  }

  async function addImageFilesAsAttachments(files) {
    const imageFiles = Array.from(files || []).filter((file) => file?.type?.startsWith("image/"));

    if (imageFiles.length === 0) {
      return;
    }

    try {
      const now = new Date();
      const imageAttachments = await Promise.all(
        imageFiles.map(async (file, index) => {
          const dataUrl = await readFileAsDataUrl(file);

          if (!dataUrl.startsWith("data:image/")) {
            throw new Error("剪贴板内容不是有效图片");
          }

          return createPastedImageAttachment(dataUrl, file, index, now);
        }),
      );

      appendDraftAttachments(imageAttachments);
      notifyWithFallback({
        title: "已添加粘贴图片",
        body: `已把 ${imageAttachments.length} 张图片加入当前任务附件。`,
        sound: false,
        flash: false,
      });
    } catch (error) {
      notifyWithFallback({
        title: "无法粘贴图片",
        body: error.message || "请确认剪贴板里是图片内容。",
        sound: false,
        flash: false,
      });
    }
  }

  async function pasteClipboardImages() {
    if (!navigator.clipboard?.read) {
      notifyWithFallback({
        title: "无法读取剪贴板",
        body: "当前环境不支持按钮读取图片，请在任务录入区直接粘贴图片。",
        sound: false,
        flash: false,
      });
      return;
    }

    try {
      const clipboardItems = await navigator.clipboard.read();
      const imageFiles = [];

      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => type.startsWith("image/"));

        if (!imageType) {
          continue;
        }

        const blob = await item.getType(imageType);
        const extension = imageMimeExtensions[imageType] || "png";
        imageFiles.push(
          new File([blob], `粘贴图片-${Date.now()}-${imageFiles.length + 1}.${extension}`, {
            type: imageType,
          }),
        );
      }

      if (imageFiles.length === 0) {
        notifyWithFallback({
          title: "剪贴板没有图片",
          body: "请先复制截图或图片，再粘贴到任务附件。",
          sound: false,
          flash: false,
        });
        return;
      }

      await addImageFilesAsAttachments(imageFiles);
    } catch (error) {
      notifyWithFallback({
        title: "无法读取剪贴板",
        body: error.message || "请在任务录入区直接粘贴图片。",
        sound: false,
        flash: false,
      });
    }
  }

  function updateVaultDraft(field, value) {
    setVaultDraft((current) => ({ ...current, [field]: value }));
  }

  function updateVaultDraftAccount(draftId, field, value) {
    setVaultDraft((current) => ({
      ...current,
      accounts: current.accounts.map((account) =>
        account.draftId === draftId ? { ...account, [field]: value } : account,
      ),
    }));
  }

  function addVaultDraftAccount() {
    setVaultDraft((current) => ({
      ...current,
      accounts: [...current.accounts, createEmptyVaultAccount()],
    }));
  }

  function removeVaultDraftAccount(draftId) {
    setVaultDraft((current) => {
      const accounts = current.accounts.filter((account) => account.draftId !== draftId);
      return { ...current, accounts: accounts.length > 0 ? accounts : [createEmptyVaultAccount()] };
    });
  }

  function updateVaultFtpClientPath(value) {
    setData((current) => ({
      ...current,
      settings: {
        ...current.settings,
        ftpClientPath: value,
      },
    }));
  }

  function resetVaultDraft() {
    setVaultDraft(createEmptyVaultDraft());
    setVaultEditingId("");
    setVaultStatus({ type: "", message: "" });
  }

  function scheduleVaultAutoLock(itemId) {
    const currentTimer = vaultUnlockTimersRef.current.get(itemId);

    if (currentTimer) {
      window.clearTimeout(currentTimer);
    }

    const timerId = window.setTimeout(() => {
      setVaultUnlockedItems((current) => {
        const next = { ...current };
        delete next[itemId];
        return next;
      });
      vaultUnlockTimersRef.current.delete(itemId);
    }, VAULT_UNLOCK_TTL_MS);

    vaultUnlockTimersRef.current.set(itemId, timerId);
  }

  async function submitVaultItem(event) {
    event.preventDefault();
    setVaultStatus({ type: "", message: "" });

    if (!vaultDraft.title.trim()) {
      setVaultStatus({ type: "error", message: "先写一个标题，之后才好找。" });
      return;
    }

    if (vaultEditingId && !vaultUnlockedItems[vaultEditingId]) {
      setVaultStatus({ type: "error", message: "编辑前请先解锁这条安全速记，避免空内容覆盖旧密文。" });
      return;
    }

    if (!hasVaultCryptoSupport()) {
      setVaultStatus({ type: "error", message: "当前环境不支持安全加密，暂时不能保存密码。" });
      return;
    }

    try {
      const now = new Date();
      const plaintext = createVaultPlaintext(vaultDraft);
      const encrypted = await encryptVaultPayload(plaintext, vaultMasterPassword);
      const baseItem = vaultEditingId
        ? vaultItems.find((item) => item.id === vaultEditingId)
        : null;
      const vaultItem = normalizeVaultItem({
        ...(baseItem || {}),
        id: vaultEditingId || createId("vault"),
        title: vaultDraft.title.trim(),
        category: vaultDraft.category,
        tags: normalizeTags(vaultDraft.tags),
        usernameHint: createVaultUsernameHint(plaintext.accounts),
        encrypted,
        createdAt: baseItem?.createdAt || now.toISOString(),
        updatedAt: now.toISOString(),
      });

      setData((current) => ({
        ...current,
        vaultItems: vaultEditingId
          ? normalizeVaultItems(current.vaultItems).map((item) => (item.id === vaultEditingId ? vaultItem : item))
          : [vaultItem, ...normalizeVaultItems(current.vaultItems)],
        logs: [
          ...current.logs,
          createLog(vaultEditingId ? "修改安全速记" : "创建安全速记", { id: vaultItem.id, title: vaultItem.title }, "敏感内容已加密保存", now),
        ],
      }));
      setVaultUnlockedItems((current) => ({
        ...current,
        [vaultItem.id]: {
          ...plaintext,
          unlockedAt: now.toISOString(),
        },
      }));
      scheduleVaultAutoLock(vaultItem.id);
      setVaultStatus({ type: "success", message: vaultEditingId ? "安全速记已更新" : "安全速记已保存" });
      setVaultDraft(createEmptyVaultDraft());
      setVaultEditingId("");
    } catch (error) {
      setVaultStatus({ type: "error", message: error.message || "保存失败，请检查主密码。" });
    }
  }

  function editVaultItem(item) {
    const unlocked = vaultUnlockedItems[item.id];

    if (activeView !== "split") {
      setActiveView("vault");
    }
    setVaultEditingId(item.id);
    setVaultDraft({
      title: item.title,
      category: item.category,
      accounts: unlocked ? toVaultAccountDrafts(unlocked.accounts) : [createEmptyVaultAccount()],
      url: unlocked?.url || "",
      note: unlocked?.note || "",
      tags: Array.isArray(item.tags) ? item.tags.join(" ") : "",
    });
    setVaultStatus({
      type: unlocked ? "success" : "error",
      message: unlocked ? "已载入解锁内容，可编辑后重新加密保存。" : "请先解锁这条速记，再编辑敏感字段。",
    });
  }

  async function unlockVaultItem(item) {
    setVaultStatus({ type: "", message: "" });

    try {
      const plaintext = normalizeVaultPlaintext(await decryptVaultPayload(item.encrypted, vaultMasterPassword));
      const now = new Date();

      setVaultUnlockedItems((current) => ({
        ...current,
        [item.id]: {
          ...plaintext,
          unlockedAt: now.toISOString(),
        },
      }));
      scheduleVaultAutoLock(item.id);
      setData((current) => ({
        ...current,
        vaultItems: normalizeVaultItems(current.vaultItems).map((vaultItem) =>
          vaultItem.id === item.id ? { ...vaultItem, lastViewedAt: now.toISOString() } : vaultItem,
        ),
        logs: [...current.logs, createLog("查看安全速记", { id: item.id, title: item.title }, "已解锁查看，日志不记录敏感内容", now)],
      }));
      setVaultStatus({ type: "success", message: "已解锁，敏感内容只在当前页面短时显示。" });
    } catch (error) {
      setVaultStatus({ type: "error", message: "解锁失败，请检查保险箱主密码。" });
    }
  }

  function lockVaultItem(itemId) {
    const currentTimer = vaultUnlockTimersRef.current.get(itemId);

    if (currentTimer) {
      window.clearTimeout(currentTimer);
      vaultUnlockTimersRef.current.delete(itemId);
    }

    setVaultUnlockedItems((current) => {
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }

  async function copyVaultValue(item, accountIndex, field, label) {
    const unlocked = vaultUnlockedItems[item.id];
    const value = unlocked?.accounts?.[accountIndex]?.[field] || "";

    if (!value) {
      setVaultStatus({ type: "error", message: `没有可复制的${label}` });
      return;
    }

    try {
      await window.sherlly?.suppressClipboardCapture?.();
      await navigator.clipboard.writeText(value);
      const now = new Date();
      setData((current) => ({
        ...current,
        logs: [...current.logs, createLog("复制安全速记", { id: item.id, title: item.title }, `复制${label}，日志不记录内容`, now)],
      }));
      setVaultStatus({ type: "success", message: `${label}已复制，30 秒后会尝试清空剪贴板。` });
      window.setTimeout(() => {
        Promise.resolve(window.sherlly?.suppressClipboardCapture?.()).finally(() => {
          navigator.clipboard?.writeText?.("").catch(() => {});
        });
      }, 30 * 1000);
    } catch (error) {
      setVaultStatus({ type: "error", message: error.message || "复制失败，当前环境可能不允许访问剪贴板。" });
    }
  }

  async function openVaultTarget(item) {
    const unlocked = vaultUnlockedItems[item.id];
    const url = String(unlocked?.url || "").trim();
    const isFtpTarget = isFtpVaultTarget(item, url);

    if (!unlocked) {
      setVaultStatus({ type: "error", message: "请先解锁这条安全速记，再打开关联地址。" });
      return;
    }

    if (!isFtpTarget && !url) {
      setVaultStatus({ type: "error", message: "这条安全速记没有可打开的网址。" });
      return;
    }

    const action = isFtpTarget
      ? { type: "path", target: getVaultFtpClientPath(data.settings) }
      : { type: "url", target: getVaultBrowserUrl(url) };

    try {
      const result = await launchAction(action);
      const now = new Date();
      const detail = result?.ok
        ? isFtpTarget
          ? "已打开 FTP 客户端，日志不记录敏感内容"
          : "已打开浏览器网址，日志不记录网址内容"
        : `打开失败：${result?.message || "未知错误"}`;

      setData((current) => ({
        ...current,
        logs: [...current.logs, createLog(result?.ok ? "打开安全速记" : "修改安全速记", item, detail, now)],
      }));
      setVaultStatus({
        type: result?.ok ? "success" : "error",
        message: result?.ok ? (isFtpTarget ? "已打开 FTP 客户端。" : "已用浏览器打开网址。") : detail,
      });
    } catch (error) {
      setVaultStatus({ type: "error", message: error.message || "打开失败，请检查目标路径或网址。" });
    }
  }

  function deleteVaultItem(item) {
    const now = new Date();

    setData((current) => ({
      ...current,
      vaultItems: normalizeVaultItems(current.vaultItems).filter((vaultItem) => vaultItem.id !== item.id),
      tombstones: [...current.tombstones, createTombstone("vaultItems", item.id, getSyncDeviceId(), now)],
      logs: [...current.logs, createLog("删除安全速记", { id: item.id, title: item.title }, "已删除加密速记", now)],
    }));
    lockVaultItem(item.id);

    if (vaultEditingId === item.id) {
      resetVaultDraft();
    }

    setVaultStatus({ type: "success", message: `已删除「${item.title}」` });
  }

  function handleTaskFormPaste(event) {
    const imageFiles = getClipboardImageFiles(event.clipboardData);

    if (imageFiles.length === 0) {
      return;
    }

    event.preventDefault();
    addImageFilesAsAttachments(imageFiles);
  }

  function removeDraftAttachment(attachmentId) {
    setDraft((current) => ({
      ...current,
      attachments: normalizeAttachments(current.attachments).filter((attachment) => attachment.id !== attachmentId),
    }));
  }

  async function previewAttachment(attachment) {
    const normalizedAttachment = normalizeAttachments([attachment])[0];

    if (!normalizedAttachment) {
      return;
    }

    setAttachmentPreview({
      attachment: normalizedAttachment,
      imageUrl: "",
      message: "",
      status: "loading",
    });

    try {
      const result = await getAttachmentPreview(normalizedAttachment);
      setAttachmentPreview((current) => {
        if (current?.attachment.id !== normalizedAttachment.id) {
          return current;
        }

        return {
          attachment: normalizedAttachment,
          imageUrl: result?.imageUrl || "",
          message: result?.message || "",
          status: result?.ok ? "ready" : "unavailable",
        };
      });
    } catch (error) {
      setAttachmentPreview((current) => {
        if (current?.attachment.id !== normalizedAttachment.id) {
          return current;
        }

        return {
          attachment: normalizedAttachment,
          imageUrl: "",
          message: error.message || "附件预览失败。",
          status: "unavailable",
        };
      });
    }
  }

  async function openTaskAttachment(attachment) {
    const result = await openAttachment(attachment.path);

    if (!result?.ok) {
      notifyWithFallback({
        title: "无法打开附件",
        body: result?.message || attachment.name,
        sound: false,
        flash: false,
      });
    }
  }

  function toggleDraftSlot(slotValue) {
    setDraft((current) => {
      const currentSlots = normalizeDailySlots(current.dailySlotValues, current.dailyTarget);
      const nextSlots = currentSlots.includes(slotValue)
        ? currentSlots.filter((value) => value !== slotValue)
        : [...currentSlots, slotValue];

      return {
        ...current,
        dailySlotValues: nextSlots,
        dailyTarget: nextSlots.length,
      };
    });
  }

  function updateDraftRepeatMode(value) {
    setDraft((current) => {
      const slots = normalizeDailySlots(current.dailySlotValues, current.dailyTarget);
      const nextSlots = value !== "daily" && !slots.length ? ["morning"] : slots;
      const repeat = normalizeTaskRepeat(current);
      return {
        ...current,
        repeatMode: value,
        repeatWeekdays: value === "weekly" && !repeat.repeatWeekdays.length ? [1] : repeat.repeatWeekdays,
        repeatMonthDays: value === "monthly" && !repeat.repeatMonthDays.length ? [1] : repeat.repeatMonthDays,
        dailySlotValues: nextSlots,
        dailyTarget: nextSlots.length,
      };
    });
  }

  function toggleDraftRepeatDate(value) {
    setDraft((current) => {
      const dates = normalizeTaskRepeat(current)[repeatDateField];
      return {
        ...current,
        [repeatDateField]: dates.includes(value) ? dates.filter((day) => day !== value) : [...dates, value],
      };
    });
  }

  function updateDraftLaunchAction(field, value) {
    setDraft((current) => ({
      ...current,
      launchAction: {
        ...current.launchAction,
        [field]: value,
      },
    }));
  }

  function resetDraft() {
    if (taskSettingsRef.current) {
      taskSettingsRef.current.open = false;
      taskSettingsRef.current.querySelector(".settings-group[open]")?.removeAttribute("open");
    }
    setDraft(emptyTaskDraft);
    setEditingId("");
  }

  function submitTask(event) {
    event.preventDefault();

    if (!draft.title.trim()) {
      return;
    }

    if (editingId) {
      setData((current) => {
        let updatedTask = null;
        const tasks = current.tasks.map((task) => {
          if (task.id !== editingId) {
            return task;
          }

          const dailySlotValues = normalizeDailySlots(draft.dailySlotValues, draft.dailyTarget);
          const reminderWindow = normalizeReminderWindow(draft.reminderStartAt, draft.reminderEndAt);

          updatedTask = {
            ...task,
            title: draft.title.trim(),
            source: draft.source.trim(),
             owner: draft.owner.trim(),
             workDomain: normalizeWorkDomain(draft.workDomain),
            dueAt: draft.dueAt ? new Date(draft.dueAt).toISOString() : reminderWindow.reminderEndAt,
            reminderStartAt: reminderWindow.reminderStartAt,
            reminderEndAt: reminderWindow.reminderEndAt,
            dailySlots: dailySlotValues,
            dailyTarget: dailySlotValues.length,
            ...normalizeTaskRepeat(draft),
            launchAction: normalizeLaunchAction(draft.launchAction),
            priority: draft.priority,
            status: draft.status,
            waitingFor: normalizeWaitingFor(draft.waitingFor),
            followUpAt: normalizeFollowUpAt(draft.followUpAt),
            followUpNote: normalizeFollowUpNote(draft.followUpNote),
            followUpDraft: normalizeFollowUpDraft(draft.followUpDraft),
            lastFollowUpRemindedAt: draft.status !== "waiting" || draft.followUpAt !== toDateTimeInputValue(task.followUpAt)
              ? ""
              : task.lastFollowUpRemindedAt || "",
            tags: draft.tags
              .split(/[,，\s]+/)
              .map((tag) => tag.trim())
              .filter(Boolean),
            note: draft.note.trim(),
            attachments: normalizeAttachments(draft.attachments),
            updatedAt: new Date().toISOString(),
          };

          return updatedTask;
        });

        return {
          ...current,
          tasks,
          logs: updatedTask
            ? [...current.logs, createLog("修改任务", updatedTask, "更新任务属性")]
            : current.logs,
        };
      });
      resetDraft();
      return;
    }

    const task = createTask(draft);
    setData((current) => ({
      ...current,
      tasks: [task, ...current.tasks],
      logs: [...current.logs, createLog("创建任务", task, "手动录入")],
    }));
    resetDraft();
  }

  function editTask(task) {
    setActiveView("tasks");
    setEditingId(task.id);
    setDraft(taskToDraft(task));
    window.requestAnimationFrame(focusTaskTitle);
  }

  function copyTask(task) {
    setActiveView("tasks");
    setEditingId("");
    setTaskFilter("active");
    setDraft(taskToCopyDraft(task));
    window.requestAnimationFrame(focusTaskTitle);
  }

  function changeTaskStatus(task, status) {
    const now = new Date();
    const updatedTask = {
      ...task,
      status,
      completedAt: status === "done" ? task.completedAt || now.toISOString() : "",
      updatedAt: now.toISOString(),
    };
    const action = status === "done" ? "完成任务" : status === "cancelled" ? "删除任务" : "修改任务";

    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
      logs: [...current.logs, createLog(action, updatedTask, `状态变更为${getStatusMeta(status).label}`, now)],
    }));
  }

  function generateTaskFollowUpDraft(task) {
    const generatedDraft = createFollowUpDraft(task);
    const now = new Date();

    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) =>
        item.id === task.id
          ? { ...item, followUpDraft: generatedDraft, updatedAt: now.toISOString() }
          : item,
      ),
    }));

    return generatedDraft;
  }

  function confirmTaskFollowUp(task, draftText) {
    const now = new Date();
    const cleanDraft = normalizeFollowUpDraft(draftText) || createFollowUpDraft(task);
    const updatedTask = {
      ...task,
      followUpDraft: cleanDraft,
      lastFollowUpRemindedAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
      logs: [...current.logs, createFollowUpLog(updatedTask, cleanDraft, now)],
    }));
    notifyWithFallback({
      title: "跟进已记录",
      body: `${task.title}${task.waitingFor ? ` · ${task.waitingFor}` : ""}`,
      sound: false,
      flash: false,
    });
  }

  async function startTask(task) {
    const action = normalizeLaunchAction(task.launchAction);
    const now = new Date();
    const nextStatus = task.status === "done" ? "todo" : "doing";
    const nextStatusLabel = getStatusMeta(nextStatus).label;

    if (action.type === "none") {
      const updatedTask = {
        ...task,
        status: nextStatus,
        updatedAt: now.toISOString(),
      };

      setData((current) => ({
        ...current,
        tasks: current.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
        logs: [...current.logs, createLog("开始执行任务", updatedTask, `未配置打开动作，已标记为${nextStatusLabel}`, now)],
      }));

      notifyWithFallback({
        title: "已开始执行任务",
        body: `${task.title} · 未配置打开动作，已标记为${nextStatusLabel}。`,
        sound: false,
        flash: false,
      });
      return;
    }

    const result = await launchAction(action);
    const detail = result?.ok
      ? `打开${launchActionTypes.find((item) => item.value === action.type)?.label || "执行动作"}：${action.target}`
      : `执行失败：${result?.message || "未知错误"}`;
    const updatedTask = result?.ok
      ? {
          ...task,
          status: nextStatus,
          updatedAt: now.toISOString(),
        }
      : task;

    setData((current) => ({
      ...current,
      tasks: result?.ok ? current.tasks.map((item) => (item.id === task.id ? updatedTask : item)) : current.tasks,
      logs: [...current.logs, createLog(result?.ok ? "开始执行任务" : "修改任务", updatedTask, detail, now)],
    }));

    notifyWithFallback({
      title: result?.ok ? "已开始执行任务" : "执行动作失败",
      body: result?.ok ? task.title : detail,
      sound: false,
      flash: !result?.ok,
    });
  }

  function completeTaskOnce(task) {
    const now = new Date();
    const progressBefore = getDailyProgress(task, now);

    if (!progressBefore.isScheduled) {
      changeTaskStatus(task, "done");
      return;
    }

    const slot = progressBefore.slotStates.find((item) => item.isAvailable);

    if (!slot) {
      return;
    }

    const completionRecord = {
      id: `${task.id}_completion_${now.getTime()}`,
      completedAt: now.toISOString(),
      slot: slot.value,
    };
    const updatedRecords = [...(Array.isArray(task.completionRecords) ? task.completionRecords : []), completionRecord];
    const taskWithRecord = {
      ...task,
      completionRecords: updatedRecords,
    };
    const progress = getDailyProgress(taskWithRecord, now);
    const updatedTask = {
      ...taskWithRecord,
      status: task.status,
      updatedAt: now.toISOString(),
    };

    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
      logs: [
        ...current.logs,
        createLog(
          progress.isReached ? "完成任务" : "修改任务",
          updatedTask,
          `${slot.label}完成，今日完成 ${progress.done}/${progress.target} 次，错过 ${progress.missed} 次`,
          now,
        ),
      ],
    }));
  }

  function deleteTask(task) {
    const now = new Date();

    setData((current) => ({
      ...current,
      tasks: current.tasks.filter((item) => item.id !== task.id),
      tombstones: [...current.tombstones, createTombstone("tasks", task.id, getSyncDeviceId(), now)],
      logs: [...current.logs, createLog("删除任务", task, "从任务列表移除", now)],
    }));

    if (editingId === task.id) {
      resetDraft();
    }
  }

  function cancelDuplicateTasks(group) {
    const duplicateIds = new Set(group.duplicateTaskIds || []);

    if (duplicateIds.size === 0) {
      return;
    }

    const now = new Date();

    setData((current) => {
      const cancelledTasks = [];
      const tasks = current.tasks.map((task) => {
        if (!duplicateIds.has(task.id) || !isActiveTask(task)) {
          return task;
        }

        const updatedTask = {
          ...task,
          status: "cancelled",
          updatedAt: now.toISOString(),
        };
        cancelledTasks.push(updatedTask);
        return updatedTask;
      });

      if (cancelledTasks.length === 0) {
        return current;
      }

      return {
        ...current,
        tasks,
        logs: [
          ...current.logs,
          ...cancelledTasks.map((task) =>
            createLog("修改任务", task, `AI整理：与「${group.primaryTask.title}」重复，已标记为已取消`, now),
          ),
        ],
      };
    });
  }

  function mergeSimilarTasks(group) {
    const mergeIds = new Set(group.mergeTaskIds || []);

    if (mergeIds.size === 0) {
      return;
    }

    const now = new Date();

    setData((current) => {
      let primaryTask = null;
      const mergedTasks = [];
      const sourceTasks = current.tasks.filter((task) => mergeIds.has(task.id) && isActiveTask(task));

      if (sourceTasks.length === 0) {
        return current;
      }

      const sourceTaskNotes = sourceTasks
        .map((task) => `- ${task.title}${task.note ? `：${task.note}` : ""}`)
        .join("\n");
      const tasks = current.tasks.map((task) => {
        if (task.id === group.primaryTask.id) {
          const existingNote = String(task.note || "").trim();
          primaryTask = {
            ...task,
            note: [existingNote, `AI整理合并：\n${sourceTaskNotes}`].filter(Boolean).join("\n\n"),
            tags: Array.from(new Set([...(Array.isArray(task.tags) ? task.tags : []), "已整理"])),
            updatedAt: now.toISOString(),
          };
          return primaryTask;
        }

        if (mergeIds.has(task.id) && isActiveTask(task)) {
          const updatedTask = {
            ...task,
            status: "cancelled",
            updatedAt: now.toISOString(),
          };
          mergedTasks.push(updatedTask);
          return updatedTask;
        }

        return task;
      });

      if (!primaryTask || mergedTasks.length === 0) {
        return current;
      }

      return {
        ...current,
        tasks,
        logs: [
          ...current.logs,
          createLog("修改任务", primaryTask, `AI整理：合并 ${mergedTasks.length} 条相似任务到备注`, now),
          ...mergedTasks.map((task) =>
            createLog("修改任务", task, `AI整理：已合并到「${primaryTask.title}」并标记为已取消`, now),
          ),
        ],
      };
    });
  }

  function markStaleTask(taskSummary) {
    const now = new Date();

    setData((current) => {
      let updatedTask = null;
      const tasks = current.tasks.map((task) => {
        if (task.id !== taskSummary.id || !isActiveTask(task)) {
          return task;
        }

        updatedTask = {
          ...task,
          priority: "low",
          tags: Array.from(new Set([...(Array.isArray(task.tags) ? task.tags : []), "长期未完成"])),
          updatedAt: now.toISOString(),
        };
        return updatedTask;
      });

      if (!updatedTask) {
        return current;
      }

      return {
        ...current,
        tasks,
        logs: [...current.logs, createLog("修改任务", updatedTask, "AI整理：标记为长期未完成并降为低优先级", now)],
      };
    });
  }

  function detectWechatTasks() {
    const detected = detectCandidatesFromText(wechatText);
    const vaultCandidates = detectVaultCandidatesFromText(wechatText);

    if (detected.length === 0 && vaultCandidates.length === 0) {
      return;
    }

    setData((current) => ({
      ...current,
      candidates: [...detected, ...current.candidates],
      vaultCandidates: [...vaultCandidates, ...current.vaultCandidates],
    }));
    setWechatText("");
  }

  function dismissVaultCandidate(candidate) {
    setData((current) => ({
      ...current,
      vaultCandidates: current.vaultCandidates.filter((item) => item.id !== candidate.id),
      tombstones: [...current.tombstones, createTombstone("vaultCandidates", candidate.id, getSyncDeviceId())],
    }));
  }

  function confirmCandidate(candidate) {
    const task = createTask(candidateToDraft(candidate));
    const now = new Date();

    setData((current) => ({
      ...current,
      tasks: [task, ...current.tasks],
      candidates: current.candidates.filter((item) => item.id !== candidate.id),
      tombstones: [...current.tombstones, createTombstone("candidates", candidate.id, getSyncDeviceId(), now)],
      logs: [...current.logs, createLog("创建任务", task, "候选任务确认入库", now)],
    }));
  }

  function dismissCandidate(candidate) {
    const now = new Date();

    setData((current) => ({
      ...current,
      candidates: current.candidates.filter((item) => item.id !== candidate.id),
      tombstones: [...current.tombstones, createTombstone("candidates", candidate.id, getSyncDeviceId(), now)],
      logs: [...current.logs, createLog("删除任务", { title: candidate.text }, "候选任务忽略", now)],
    }));
  }

  function toggleSound() {
    setData((current) => ({
      ...current,
      settings: {
        ...current.settings,
        soundEnabled: !current.settings.soundEnabled,
      },
    }));
  }

  function toggleClipboardCapture() {
    if (!window.sherlly?.setClipboardCapture) {
      setSyncError("剪贴板捕获仅支持 Windows 桌面端。");
      return;
    }

    setData((current) => ({
      ...current,
      settings: {
        ...current.settings,
        clipboardCaptureEnabled: !current.settings.clipboardCaptureEnabled,
      },
    }));
  }

  function addExternalConnection(provider) {
    const connection = createExternalConnection(provider);

    if (!connection) {
      return;
    }

    setData((current) => ({
      ...current,
      settings: {
        ...current.settings,
        externalConnections: upsertExternalConnection(current.settings?.externalConnections, connection),
      },
    }));
  }

  function updateExternalConnection(connectionId, transform) {
    setData((current) => ({
      ...current,
      settings: {
        ...current.settings,
        externalConnections: normalizeExternalConnections(current.settings?.externalConnections).map((connection) =>
          connection.id === connectionId ? transform(connection) : connection,
        ),
      },
    }));
  }

  function grantExternalConnection(connection) {
    updateExternalConnection(connection.id, (current) => grantExternalConnectionConsent(current));
  }

  function revokeExternalConnectionRecord(connection) {
    updateExternalConnection(connection.id, (current) => revokeExternalConnection(current));
  }

  async function syncGoogleCalendarStatus() {
    if (!cloudSyncEnabled || !account) {
      return;
    }

    try {
      const status = await getGoogleCalendarStatus();
      setGoogleCalendarStatus(status);
    } catch (error) {
      setGoogleCalendarStatus({ connected: false, scope: "", updatedAt: "" });
      setGoogleCalendarMessage(error.message || "Google Calendar 状态读取失败");
    }
  }

  async function connectGoogleCalendar() {
    setIsGoogleCalendarBusy(true);
    setGoogleCalendarMessage("");

    try {
      const result = await startGoogleCalendarOAuth();

      if (!result?.authorizationUrl) {
        throw new Error("Google OAuth 未返回授权地址");
      }

      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setGoogleCalendarMessage(error.message || "启动 Google Calendar 授权失败");
      setIsGoogleCalendarBusy(false);
    }
  }

  async function refreshGoogleCalendarEvents() {
    setIsGoogleCalendarBusy(true);
    setGoogleCalendarMessage("");

    try {
      const result = await listGoogleCalendarEvents();
      setGoogleCalendarEvents(Array.isArray(result?.events) ? result.events : []);
      setGoogleCalendarStatus((current) => ({
        ...current,
        connected: true,
        updatedAt: result?.fetchedAt || current.updatedAt,
      }));
    } catch (error) {
      setGoogleCalendarMessage(error.message || "Google Calendar 读取失败");
    } finally {
      setIsGoogleCalendarBusy(false);
    }
  }

  async function disconnectGoogleCalendarRecord(connection) {
    if (!window.confirm("断开 Google Calendar 并删除服务端 refresh token？")) {
      return;
    }

    setIsGoogleCalendarBusy(true);
    setGoogleCalendarMessage("");

    try {
      await disconnectGoogleCalendarApi();
      setGoogleCalendarStatus({ connected: false, scope: "", updatedAt: "" });
      setGoogleCalendarEvents([]);
      if (connection) {
        revokeExternalConnectionRecord(connection);
      }
    } catch (error) {
      setGoogleCalendarMessage(error.message || "断开 Google Calendar 失败");
    } finally {
      setIsGoogleCalendarBusy(false);
    }
  }

  function updateAuthDraft(field, value) {
    setAuthDraft((current) => ({ ...current, [field]: value }));
  }

  function resetTurnstileToken() {
    setTurnstileToken("");
    setTurnstileResetKey((current) => current + 1);
  }

  const handleTurnstileError = useCallback((message) => {
    setTurnstileToken("");
    setAuthError(message);
  }, []);

  function switchAuthMode(nextMode) {
    setAuthMode(nextMode);
    setAuthError("");
    resetTurnstileToken();
  }

  async function submitAuth(event) {
    event.preventDefault();
    setAuthError("");

    if (turnstileSiteKey && !turnstileToken) {
      setAuthError("请先完成人类验证");
      return;
    }

    setIsAuthenticating(true);

    try {
      const credentials = {
        ...authDraft,
        turnstileToken,
      };
      const auth =
        authMode === "register" ? await registerAccount(credentials) : await loginAccount(credentials);

      setAccount(auth.user);
      setAuthDraft({ username: authDraft.username, password: "", displayName: authDraft.displayName });
      setUsernameDraft({ currentPassword: "", nextUsername: auth.user?.username || "" });
      resetTurnstileToken();
      displayData(initialData);
      setIsLoaded(false);
    } catch (error) {
      console.error(error);
      setAuthError(error.message || "登录失败，请稍后重试");
      resetTurnstileToken();
    } finally {
      setIsAuthenticating(false);
    }
  }

  async function handleLogout() {
    setAuthError("");

    try {
      await logoutAccount();
    } catch (error) {
      console.error(error);
    }

    setAccount(null);
    displayData(initialData);
    setUsernameDraft({ currentPassword: "", nextUsername: "" });
    setPasswordDraft({ currentPassword: "", nextPassword: "", confirmPassword: "" });
    setPasswordStatus({ type: "", message: "" });
    setIsLoaded(true);
  }

  function updatePasswordDraft(field, value) {
    setPasswordDraft((current) => ({ ...current, [field]: value }));
    setPasswordStatus({ type: "", message: "" });
  }

  function updateUsernameDraft(field, value) {
    setUsernameDraft((current) => ({ ...current, [field]: value }));
    setUsernameStatus({ type: "", message: "" });
  }

  async function submitUsernameChange(event) {
    event.preventDefault();
    setUsernameStatus({ type: "", message: "" });

    const nextUsername = usernameDraft.nextUsername.trim().toLowerCase();
    if (!/^[\w.@-]{3,80}$/.test(nextUsername)) {
      setUsernameStatus({ type: "error", message: "用户名需为 3-80 位，只能包含字母、数字、下划线、点、@ 或连字符" });
      return;
    }

    if (nextUsername === String(account?.username || "").toLowerCase()) {
      setUsernameStatus({ type: "error", message: "新用户名不能与当前用户名相同" });
      return;
    }

    if (!usernameDraft.currentPassword) {
      setUsernameStatus({ type: "error", message: "请输入当前密码以确认修改" });
      return;
    }

    setIsUsernameSaving(true);

    try {
      const result = await changeUsername({
        currentPassword: usernameDraft.currentPassword,
        nextUsername,
      });
      if (result?.user) {
        setAccount(result.user);
      }
      setUsernameDraft({ currentPassword: "", nextUsername: result?.user?.username || nextUsername });
      setUsernameStatus({ type: "success", message: "用户名已更新" });
    } catch (error) {
      console.error(error);

      if (isAuthRequiredError(error)) {
        setAccount(null);
        setAuthError(error.message || "请重新登录 Sherlly 账号");
        return;
      }

      setUsernameStatus({ type: "error", message: error.message || "修改用户名失败，请稍后重试" });
    } finally {
      setIsUsernameSaving(false);
    }
  }

  async function submitDisplayNameChange(event) {
    event.preventDefault();
    setDisplayNameStatus({ type: "", message: "" });

    const nextDisplayName = displayNameDraft.nextDisplayName.trim();
    if (!nextDisplayName) {
      setDisplayNameStatus({ type: "error", message: "昵称不能为空" });
      return;
    }

    if (nextDisplayName.length < 1 || nextDisplayName.length > 40) {
      setDisplayNameStatus({ type: "error", message: "昵称需为 1-40 位" });
      return;
    }

    if (nextDisplayName === String(account?.displayName || "")) {
      setDisplayNameStatus({ type: "error", message: "新昵称不能与当前昵称相同" });
      return;
    }

    if (!displayNameDraft.currentPassword) {
      setDisplayNameStatus({ type: "error", message: "请输入当前密码以确认修改" });
      return;
    }

    setIsDisplayNameSaving(true);

    try {
      const result = await changeDisplayName({
        currentPassword: displayNameDraft.currentPassword,
        nextDisplayName,
      });
      if (result?.user) {
        setAccount(result.user);
      }
      setDisplayNameDraft({ currentPassword: "", nextDisplayName: result?.user?.displayName || nextDisplayName });
      setDisplayNameStatus({ type: "success", message: "昵称已更新" });
    } catch (error) {
      console.error(error);

      if (isAuthRequiredError(error)) {
        setAccount(null);
        setAuthError(error.message || "请重新登录 Sherlly 账号");
        return;
      }

      setDisplayNameStatus({ type: "error", message: error.message || "修改昵称失败，请稍后重试" });
    } finally {
      setIsDisplayNameSaving(false);
    }
  }

  async function submitPasswordChange(event) {
    event.preventDefault();
    setPasswordStatus({ type: "", message: "" });

    if (passwordDraft.nextPassword !== passwordDraft.confirmPassword) {
      setPasswordStatus({ type: "error", message: "两次输入的新密码不一致" });
      return;
    }

    if (passwordDraft.nextPassword.length < 6) {
      setPasswordStatus({ type: "error", message: "新密码至少需要 6 位" });
      return;
    }

    setIsPasswordSaving(true);

    try {
      const result = await changePassword(passwordDraft);
      setPasswordDraft({ currentPassword: "", nextPassword: "", confirmPassword: "" });
      setPasswordStatus({
        type: "success",
        message: `密码已更新，已退出其他设备 ${result?.signedOutSessions || 0} 个会话。`,
      });
    } catch (error) {
      console.error(error);

      if (isAuthRequiredError(error)) {
        setAccount(null);
        setAuthError(error.message || "请重新登录 Sherlly 账号");
        return;
      }

      setPasswordStatus({ type: "error", message: error.message || "修改密码失败，请稍后重试" });
    } finally {
      setIsPasswordSaving(false);
    }
  }

  if (cloudSyncEnabled && !account) {
    return (
      <AuthScreen
        draft={authDraft}
        error={authError}
        isSubmitting={isAuthenticating}
        mode={authMode}
        onModeChange={switchAuthMode}
        onSubmit={submitAuth}
        onTurnstileChange={setTurnstileToken}
        onTurnstileError={handleTurnstileError}
        onUpdate={updateAuthDraft}
        turnstileResetKey={turnstileResetKey}
        turnstileSiteKey={turnstileSiteKey}
        turnstileToken={turnstileToken}
      />
    );
  }

  if (!isLoaded) {
    return (
      <main className="sync-status-banner" aria-live="polite">
        <span>{syncError || "正在读取数据…"}</span>
        {syncError && <button type="button" onClick={retryCloudSync}>刷新数据</button>}
      </main>
    );
  }

  const isSplitView = activeView === "split";
  const vaultPanel = (
    <VaultPanel
      compact={isSplitView}
      categoryFilter={vaultCategoryFilter}
      cryptoSupported={hasVaultCryptoSupport()}
      draft={vaultDraft}
      editingId={vaultEditingId}
      ftpClientPath={String(data.settings?.ftpClientPath ?? DEFAULT_FTP_CLIENT_PATH)}
      items={filteredVaultItems}
      masterPassword={vaultMasterPassword}
      onAddAccount={addVaultDraftAccount}
      onCancelEdit={resetVaultDraft}
      onCategoryFilterChange={setVaultCategoryFilter}
      onCopyValue={copyVaultValue}
      onDeleteItem={deleteVaultItem}
      onEditItem={editVaultItem}
      onFtpClientPathChange={updateVaultFtpClientPath}
      onLockItem={lockVaultItem}
      onMasterPasswordChange={setVaultMasterPassword}
      onOpenTarget={openVaultTarget}
      onRemoveAccount={removeVaultDraftAccount}
      onSearchChange={setVaultSearchQuery}
      onSubmit={submitVaultItem}
      onUnlockItem={unlockVaultItem}
      onUpdateAccount={updateVaultDraftAccount}
      onUpdateDraft={updateVaultDraft}
      searchQuery={vaultSearchQuery}
      stats={vaultStats}
      status={vaultStatus}
      unlockedItems={vaultUnlockedItems}
    />
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Sherlly Assistant</p>
          <div className="topbar-title-row">
            <h1>工作事项闭环</h1>
            {cloudSyncAvailable ? (
              <SyncStatusIndicator
                status={syncStatus}
                error={syncError}
                mode={syncMode}
                conflictPolicy={syncConflictPolicy}
                onModeChange={handleSyncModeChange}
                onConflictPolicyChange={handleSyncConflictPolicyChange}
                onRefresh={retryCloudSync}
              />
            ) : null}
          </div>
        </div>
        <div className="topbar-actions">
          {window.sherlly?.showSticky && <>
            <button className="secondary-button" type="button" onClick={() => window.sherlly.showSticky("tasks")}>
              <ClipboardList size={16} />任务便签
            </button>
            <button className="secondary-button" type="button" onClick={() => window.sherlly.showSticky("vault")}>
              <ShieldCheck size={16} />速记便签
            </button>
          </>}
          <button
            className="secondary-button"
            type="button"
            onClick={refreshPage}
            disabled={isPageRefreshing}
            aria-busy={isPageRefreshing}
            title="重新加载整个页面，无需重启应用；尚未提交的表单内容会清空"
          >
            <RefreshCw size={17} aria-hidden="true" />
            {isPageRefreshing ? "正在刷新…" : "刷新页面"}
          </button>
          {account ? (
            <>
              <button className="account-chip" type="button" onClick={() => setActiveView("profile")} title="个人信息">
                <UserRound size={16} />
                <span>{account.displayName || account.username}</span>
              </button>
              <button className="icon-button" type="button" onClick={handleLogout} title="退出登录">
                <LogOut size={18} />
              </button>
            </>
          ) : null}
          <button className="icon-button" type="button" onClick={toggleSound} title="切换声音提醒">
            {data.settings.soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          <button className="secondary-button" type="button" onClick={() => setActiveView(activeView === "reminders" ? "tasks" : "reminders")}>
            <Bell size={17} />
            {activeView === "reminders" ? "返回任务" : "每日提醒"}
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={toggleClipboardCapture}
            title={`${data.settings.clipboardCaptureEnabled ? "关闭" : "开启"}剪贴板捕获（仅桌面端）：识别为企业微信或微信的文字无需关键词，其他文字需命中任务关键词；图片也会进入候选池`}
          >
            {data.settings.clipboardCaptureEnabled ? <ClipboardCheck size={18} /> : <ClipboardX size={18} />}
          </button>
          <button className="primary-button" type="button" onClick={() => activateQuickCapture("手动录入")}>
            <Plus size={18} />
            <span>新任务</span>
            <kbd>Ctrl+Alt+S</kbd>
          </button>
        </div>
      </header>

      {pageRefreshError ? (
        <p className="profile-message is-error" role="alert">{pageRefreshError}</p>
      ) : null}

      {shouldShowUpdateStatus(updateStatus, dismissedUpdateKey) ? (
        <UpdateBanner
          isBusy={isUpdateActionPending}
          onDismiss={dismissUpdateBanner}
          onDownload={downloadAndInstallUpdate}
          onRetry={retryUpdateCheck}
          status={updateStatus}
        />
      ) : null}

      {reminderAlerts.length > 0 ? (
        <section className="reminder-alerts" aria-label="提醒消息" aria-live="polite" role="status">
          {reminderAlerts.map((alert) => (
            <article className="reminder-alert" key={alert.id}>
              <Bell size={18} />
              <div>
                <strong>{alert.title}</strong>
                <p>{alert.body}</p>
                <span>{formatDateTime(alert.createdAt)}</span>
              </div>
              <button className="icon-button" type="button" onClick={() => dismissReminderAlert(alert.id)} title="关闭提醒">
                <X size={16} />
              </button>
            </article>
          ))}
        </section>
      ) : null}

      <nav className="workspace-nav" aria-label="工作区导航">
        <div className="workspace-links">
          {viewOptions.map(({ value, label, icon: Icon }) => (
            <button
              type="button"
              key={value}
              aria-current={activeView === value ? "page" : undefined}
              onClick={() => setActiveView(value)}
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <label className="workspace-picker">
          工作区
          <select value={activeView} onChange={(event) => setActiveView(event.target.value)}>
            {viewOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            {activeView === "profile" && <option value="profile">个人信息</option>}
            {activeView === "reminders" && <option value="reminders">每日提醒</option>}
          </select>
        </label>
      </nav>

      {activeView === "tasks" && (
        <MobileHomePanel
          captureStatus={mobileCaptureStatus}
          isVoiceListening={isVoiceListening}
          now={currentTime}
          onAddToCalendar={downloadTaskCalendar}
          onCompleteTask={completeMobileTask}
          onOpenFullBoard={() => document.getElementById("workspace-layout")?.scrollIntoView({ block: "start" })}
          onQuickTextChange={setMobileQuickText}
          onStartTask={startTask}
          onStartVoice={startMobileVoiceCapture}
          onSubmitQuickTask={submitMobileQuickTask}
          onViewTask={(task) => setDetailTaskId(task.id)}
          quickText={mobileQuickText}
          tasks={mobileFocusTasks}
        />
      )}

      {["tasks", "reminders"].includes(activeView) ? null : (
      <section className="metrics-grid" aria-label="任务概览">
        <Metric icon={<ListChecks size={20} />} label="未完成" value={taskStats.active} />
        <Metric icon={<Bell size={20} />} label="已逾期" value={taskStats.overdue} tone="danger" />
        <Metric icon={<Clock3 size={20} />} label="等待他人" value={taskStats.waiting} />
        <Metric icon={<CheckCircle2 size={20} />} label="已完成" value={taskStats.done} tone="success" />
      </section>
      )}

      <div
        id="workspace-layout"
        className={`workspace-grid ${["profile", "vault", "memory", "connections", "tools", "reminders", "notebook"].includes(activeView) ? "profile-grid" : ""} ${activeView === "tasks" ? "tasks-dual-column" : ""} ${isSplitView ? "split-workspace" : ""} ${isViewTransitioning ? "is-transitioning" : ""}`}
        style={isSplitView ? {
          "--split-left": `calc(${splitRatio * 100}% - 8px)`,
          "--split-right": `calc(${(1 - splitRatio) * 100}% - 8px)`,
        } : undefined}
      >
        <section
          className="task-area"
          aria-label={
            activeView === "profile" ? "个人信息" :
            activeView === "reminders" ? "每日提醒" :
            isSplitView ? "任务看板" : viewOptions.find((option) => option.value === activeView)?.label
          }
        >
          {activeView === "tasks" || isSplitView ? (
            <>
              {activeView === "tasks" ? (
                <section className="metrics-grid" aria-label="任务概览">
                  <Metric icon={<ListChecks size={20} />} label="未完成" value={taskStats.active} />
                  <Metric icon={<Bell size={20} />} label="已逾期" value={taskStats.overdue} tone="danger" />
                  <Metric icon={<Clock3 size={20} />} label="等待他人" value={taskStats.waiting} />
                  <Metric icon={<CheckCircle2 size={20} />} label="已完成" value={taskStats.done} tone="success" />
                </section>
              ) : null}
              <div className="section-toolbar">
                <div>
                  <p className="eyebrow">Task Board</p>
                  <h2>任务管理</h2>
                </div>
                <div className="search-box">
                  <Search size={16} />
                  <input
                    type="search"
                    placeholder="搜索标题、负责人、标签"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                  />
                  <button
                    className="icon-button"
                    type="button"
                    onClick={handleRefresh}
                    title="刷新页面"
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
              </div>

              <div className="segmented-control" aria-label="任务筛选">
                <Filter size={16} />
                {filterOptions.map((option) => (
                  <button
                    key={option.value}
                    className={taskFilter === option.value ? "is-active" : ""}
                    type="button"
                    onClick={() => setTaskFilter(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {taskFilter === "deferred" ? (
                <p>延期任务暂不提醒，也不计入未完成和逾期；无需设置日期，可随时恢复为待办。</p>
              ) : null}

              <ScheduleSuggestionsPanel
                onAddToCalendar={(task) => {
                  const fullTask = data.tasks.find((item) => item.id === task.id);
                  if (fullTask) {
                    downloadTaskCalendar(fullTask);
                  }
                }}
                onViewTask={(taskId) => setDetailTaskId(taskId)}
                suggestions={scheduleSuggestions.suggestions}
              />

              <div
                className={`task-board ${taskFilter !== "all" ? "is-compact-view" : ""} ${taskFilter === "overdue" ? "is-overdue-view" : ""}`}
                aria-label="任务状态看板"
                style={{ "--task-board-columns": taskBoardStatuses.length }}
              >
                {filteredTasks.length === 0 ? (
                  <EmptyState icon={<Inbox size={24} />} text="当前筛选下没有任务" />
                ) : (
                  taskBoardStatuses.map((status) => {
                    const columnTasks = tasksByBoardStatus.get(status.value) || [];

                    return (
                      <section className={`task-board-column status-${status.value}`} key={status.value}>
                        <header className="task-board-column-heading">
                          <div>
                            <span className="task-board-status-dot" aria-hidden="true" />
                            <h3>{status.label}</h3>
                          </div>
                          <strong>{columnTasks.length}</strong>
                        </header>
                        <div className="task-board-column-list">
                          {columnTasks.length === 0 ? (
                            <p className="task-board-empty">暂无任务</p>
                          ) : (
                            columnTasks.map((task) => (
                              <TaskRow
                                key={task.id}
                                task={task}
                                onCopy={copyTask}
                                onEdit={editTask}
                                onStatusChange={changeTaskStatus}
                                onStart={startTask}
                                onCompleteOnce={completeTaskOnce}
                                onPreviewAttachment={previewAttachment}
                                onDelete={deleteTask}
                                now={currentTime}
                              />
                            ))
                          )}
                        </div>
                      </section>
                    );
                  })
                )}
              </div>

              {taskFilter === "done" && doneTasksPageCount > 1 ? (
                <nav className="task-pagination" aria-label="已完成任务分页">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={currentDoneTasksPage === 1}
                    onClick={() => setDoneTasksPage(Math.max(1, currentDoneTasksPage - 1))}
                  >
                    上一页
                  </button>
                  <span aria-live="polite">
                    第 {currentDoneTasksPage} / {doneTasksPageCount} 页 · 共 {filteredTasks.length} 条
                  </span>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={currentDoneTasksPage === doneTasksPageCount}
                    onClick={() => setDoneTasksPage(Math.min(doneTasksPageCount, currentDoneTasksPage + 1))}
                  >
                    下一页
                  </button>
                </nav>
              ) : null}

            </>
          ) : activeView === "reminders" ? (
            <RemindersPanel
              error={reminderRuntimeError}
              onDelete={deleteRecurringReminder}
              onSave={saveRecurringReminder}
              reminders={data.reminders}
            />
          ) : activeView === "profile" ? (
              <ProfilePanel
              account={account}
              usernameDraft={usernameDraft}
              usernameStatus={usernameStatus}
              isUsernameSaving={isUsernameSaving}
              draft={passwordDraft}
              importPreview={importPreview}
              diagnostics={diagnostics}
              isSubmitting={isPasswordSaving}
              onApplyImport={applyDataImport}
              onExportData={exportAccountData}
              onImportDataFile={handleDataImport}
              onRunDiagnostics={handleRunDiagnostics}
              onSubmit={submitPasswordChange}
              onSubmitUsername={submitUsernameChange}
              onUpdate={updatePasswordDraft}
              onUpdateUsername={updateUsernameDraft}
              portabilityStatus={portabilityStatus}
              status={passwordStatus}
              syncStatus={syncStatus}
            />
          ) : activeView === "connections" ? (
            <ExternalConnectionsPanel
              accountId={account?.id}
              cloudEnabled={cloudSyncEnabled}
              refreshData={() => dataSessionRef.current?.refresh()}
              connections={externalConnections}
              googleCalendarEvents={googleCalendarEvents}
              googleCalendarMessage={googleCalendarMessage}
              googleCalendarStatus={googleCalendarStatus}
              isGoogleCalendarBusy={isGoogleCalendarBusy}
              onAdd={addExternalConnection}
              onConnectGoogle={connectGoogleCalendar}
              onGrant={grantExternalConnection}
              onRefreshGoogle={refreshGoogleCalendarEvents}
              onRevoke={revokeExternalConnectionRecord}
              onDisconnectGoogle={disconnectGoogleCalendarRecord}
            />
          ) : activeView === "vault" ? (
            vaultPanel
          ) : activeView === "assistant" ? (
            <AiWorkspacePanel
              answer={aiWorkspaceAnswer}
              draftQuestion={assistantDraftQuestion}
              onAskPreset={askAssistant}
              onPreviewAttachment={previewAttachment}
              onQuestionChange={setAssistantDraftQuestion}
              onSubmitQuestion={askAssistant}
              onViewTask={(task) => setDetailTaskId(task.id)}
              question={assistantQuestion}
            />
          ) : activeView === "memory" ? (
            <WorkMemoryPanel
              habits={data.habits}
              memory={workMemoryLibrary}
              onDeleteHabit={(habitId) =>
                setData((current) => ({
                  ...current,
                  habits: current.habits.filter((habit) => habit.id !== habitId),
                  tombstones: [...current.tombstones, createTombstone("habits", habitId, getSyncDeviceId())],
                }))
              }
              onHabitsChange={(habits) => setData((current) => ({ ...current, habits }))}
              onViewTask={(task) => setDetailTaskId(task.id)}
            />
          ) : activeView === "notebook" ? (
            <NotebookPanel
              notes={data.notes}
              selectedNoteId={selectedNoteId}
              onSelectNote={setSelectedNoteId}
              onCreateNote={() => {
                const now = new Date().toISOString();
                const note = { id: createId("note"), title: "", content: "", attachments: [], createdAt: now, updatedAt: now };
                setData((current) => ({ ...current, notes: [note, ...current.notes] }));
                setSelectedNoteId(note.id);
              }}
              onSaveNote={(note) => setData((current) => ({
                ...current,
                notes: current.notes.map((item) => item.id === note.id ? note : item),
              }))}
              onDeleteNote={(noteId) => {
                setData((current) => ({
                  ...current,
                  notes: current.notes.filter((item) => item.id !== noteId),
                  tombstones: [...current.tombstones, createTombstone("notes", noteId, getSyncDeviceId())],
                }));
                setSelectedNoteId("");
              }}
              onAddAttachments={async () => {
                const result = await selectAttachments();
                if (!result?.ok) {
                  notifyWithFallback({ title: "无法选择附件", body: result?.message || "请在 Electron 桌面端选择附件。", sound: false, flash: false });
                  return [];
                }
                return (result.filePaths || []).map((filePath) => createAttachment(filePath));
              }}
              onPreviewAttachment={previewAttachment}
              onOpenAttachment={openTaskAttachment}
            />
          ) : activeView === "tools" ? (
            <ToolsLibraryPanel
              tools={data.tools}
              onToolsChange={(tools) => setData((current) => ({ ...current, tools }))}
              onDeleteTool={(toolId) =>
                setData((current) => ({
                  ...current,
                  tools: current.tools.filter((tool) => tool.id !== toolId),
                  tombstones: [
                    ...current.tombstones,
                    createTombstone("tools", toolId, getSyncDeviceId()),
                  ],
                }))
              }
            />
          ) : (
            <ReportPanel
              dailyReport={dailyReport}
              logRange={logRange}
              onCancelDuplicateTasks={cancelDuplicateTasks}
              onMarkStaleTask={markStaleTask}
              onMergeSimilarTasks={mergeSimilarTasks}
              onLogRangeChange={setLogRange}
              onPreviewAttachment={previewAttachment}
              onViewTask={(task) => setDetailTaskId(task.id)}
              organizingSuggestions={organizingSuggestions}
              visibleLogs={visibleLogs}
            />
          )}
        </section>

        {isSplitView ? (
          <div
            className="split-divider"
            role="separator"
            aria-label="调整任务看板与安全速记的分屏宽度"
            aria-orientation="vertical"
            aria-valuemin={35}
            aria-valuemax={70}
            aria-valuenow={Math.round(splitRatio * 100)}
            tabIndex={0}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
              event.preventDefault();
              const direction = event.key === "ArrowRight" ? 0.02 : -0.02;
              setSplitRatio((ratio) => Math.min(0.7, Math.max(0.35, ratio + direction)));
            }}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const bounds = event.currentTarget.parentElement.getBoundingClientRect();
              const isStacked = window.matchMedia("(max-width: 1100px)").matches;
              const ratio = isStacked
                ? (event.clientY - bounds.top) / bounds.height
                : (event.clientX - bounds.left) / bounds.width;
              setSplitRatio(Math.min(0.7, Math.max(0.35, ratio)));
            }}
          />
        ) : null}

        {isSplitView ? (
          <section className="task-area split-vault-area" aria-label="安全速记" tabIndex={0}>
            {vaultPanel}
          </section>
        ) : null}

        {["profile", "vault", "memory", "connections", "tools", "split", "reminders", "notebook"].includes(activeView) ? null : (
        <aside className="side-rail" aria-label="录入与候选任务">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{editingId ? "编辑任务" : "任务录入"}</h2>
              </div>
              {editingId ? (
                <button className="icon-button" type="button" onClick={resetDraft} title="取消编辑">
                  <X size={18} />
                </button>
              ) : null}
            </div>

            <form className="task-form" id="task-form" onPaste={handleTaskFormPaste} onSubmit={submitTask}>
              <label>
                标题
                <input
                  id="task-title"
                  ref={titleInputRef}
                  value={draft.title}
                  onChange={(event) => updateDraft("title", event.target.value)}
                  placeholder="例如：周五前发报价给王总"
                />
              </label>

              <label>
                截止时间
                <input
                  type="datetime-local"
                  value={draft.dueAt}
                  onChange={(event) => updateDraft("dueAt", event.target.value)}
                />
              </label>

              <details className="capture-options" ref={taskSettingsRef} key={editingId || "new"} open={Boolean(editingId)}
                onInvalidCapture={(event) => {
                  event.currentTarget.open = true;
                  const group = event.target.closest(".settings-group");
                  if (group) group.open = true;
                }}>
                <summary><span>更多任务设置</span><ChevronDown size={16} aria-hidden="true" /></summary>
                <div className="capture-fields">
                  <div className="settings-pair">
                    <label>
                      状态
                      <select
                        value={draft.status}
                        onChange={(event) => {
                          updateDraft("status", event.target.value);
                          if (event.target.value === "waiting") followUpSettingsRef.current.open = true;
                        }}
                      >
                        {taskStatuses.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      优先级
                      <select value={draft.priority} onChange={(event) => updateDraft("priority", event.target.value)}>
                        {priorities.map((priority) => (
                          <option key={priority.value} value={priority.value}>
                            {priority.label} · {priority.reminderMinutes} 分钟
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <TaskSettingsGroup title="提醒与时段" summary={scheduleSummary}>
                    <label>
                      重复周期
                      <select value={draftRepeat.repeatMode} onChange={(event) => updateDraftRepeatMode(event.target.value)}>
                        {repeatModes.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
                      </select>
                    </label>
                    {isRepeatingByDate ? (
                      <fieldset className="slot-fieldset">
                        <legend>{draftRepeat.repeatMode === "weekly" ? "每周日期（可多选）" : "每月日期（可多选）"}</legend>
                        <div className={`slot-options repeat-date-options is-${draftRepeat.repeatMode}`}>
                          {repeatDateOptions.map((day, index) => (
                            <label className="slot-option" key={day.value}>
                              <input
                                type="checkbox"
                                aria-label={draftRepeat.repeatMode === "monthly" ? `每月 ${day.value} 号` : day.label}
                                checked={draftRepeat[repeatDateField].includes(day.value)}
                                onChange={() => toggleDraftRepeatDate(day.value)}
                                ref={index === 0 ? (input) => input?.setCustomValidity(draftRepeat[repeatDateField].length ? "" : "请至少选择一个日期。") : undefined}
                              />
                              <span>{day.label}</span>
                            </label>
                          ))}
                        </div>
                        <p>{draftRepeat.repeatMode === "monthly" ? "当月没有所选日期时跳过，不会顺延。" : "仅在所选星期执行，可选择多个日期。"}</p>
                      </fieldset>
                    ) : null}
                    <fieldset className="slot-fieldset">
                      <legend>{isRepeatingByDate ? "执行时段" : "每日时段"}</legend>
                      <div className="slot-options">
                        {dailySlots.map((slot, index) => (
                          <label className="slot-option" key={slot.value}>
                            <input
                              type="checkbox"
                              checked={selectedDraftSlots.includes(slot.value)}
                              onChange={() => toggleDraftSlot(slot.value)}
                              ref={index === 0 ? (input) => input?.setCustomValidity(isRepeatingByDate && !selectedDraftSlots.length ? "请至少选择一个执行时段。" : "") : undefined}
                            />
                            <span>{slot.label}</span>
                          </label>
                        ))}
                      </div>
                      <p>{selectedDraftSlots.length ? "错过时段后不会自动顺延。" : isRepeatingByDate ? "请至少选择一个执行时段。" : "留空即为常规计划。"}</p>
                    </fieldset>
                    <label>
                      提醒开始时间
                      <input
                        type="datetime-local"
                        value={draft.reminderStartAt}
                        required={Boolean(draft.reminderEndAt)}
                        onChange={(event) => updateDraft("reminderStartAt", event.target.value)}
                      />
                    </label>
                    <label>
                      提醒结束时间
                      <input
                        type="datetime-local"
                        value={draft.reminderEndAt}
                        required={Boolean(draft.reminderStartAt)}
                        ref={(input) => {
                          const invalidOrder = draft.reminderStartAt && draft.reminderEndAt
                            && new Date(draft.reminderEndAt) <= new Date(draft.reminderStartAt);
                          input?.setCustomValidity(invalidOrder ? "结束时间须晚于开始时间。" : "");
                        }}
                        onChange={(event) => updateDraft("reminderEndAt", event.target.value)}
                      />
                    </label>
                  </TaskSettingsGroup>

                  <TaskSettingsGroup title="等待跟进" summary={followUpSummary} detailsRef={followUpSettingsRef}>
                    <label>
                      等待对象
                      <input
                        value={draft.waitingFor}
                        onChange={(event) => updateDraft("waitingFor", event.target.value)}
                        placeholder="例如：王总 / 客户 / 同事"
                      />
                    </label>
                    <label>
                      下次跟进时间
                      <input
                        type="datetime-local"
                        value={draft.followUpAt}
                        onChange={(event) => updateDraft("followUpAt", event.target.value)}
                      />
                    </label>
                    <label>
                      跟进上下文
                      <input
                        value={draft.followUpNote}
                        onChange={(event) => updateDraft("followUpNote", event.target.value)}
                        placeholder="例如：确认合同盖章进度"
                      />
                    </label>
                    <label>
                      催办草稿
                      <textarea
                        value={draft.followUpDraft}
                        onChange={(event) => updateDraft("followUpDraft", event.target.value)}
                        rows={3}
                        placeholder="输入催办消息，或用下方按钮生成"
                      />
                    </label>
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => updateDraft("followUpDraft", createFollowUpDraft({
                        title: draft.title,
                        waitingFor: draft.waitingFor,
                        followUpNote: draft.followUpNote,
                      }))}
                      disabled={!draft.title.trim()}
                    >
                      <MessageSquareText size={17} />
                      生成催办草稿
                    </button>
                    <p>跟进提醒用于「等待他人」状态。催办草稿需手动发送。</p>
                  </TaskSettingsGroup>

                  <TaskSettingsGroup title="归属与备注" summary={assignmentSummary}>
                    <div className="settings-pair">
                      <label>
                        负责人
                        <select value={draft.owner} onChange={(event) => updateDraft("owner", event.target.value)}>
                          <option value="">请选择负责人</option>
                          {withCurrentOption(ownerOptions, draft.owner).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        工作域
                        <select value={draft.workDomain} onChange={(event) => updateDraft("workDomain", event.target.value)}>
                          <option value="">自动识别</option>
                          {workDomains.map((domain) => (
                            <option key={domain.value} value={domain.value}>
                              {domain.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        来源
                        <select value={draft.source} onChange={(event) => updateDraft("source", event.target.value)}>
                          {withCurrentOption(sourceOptions, draft.source).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        标签
                        <input
                          value={draft.tags}
                          onChange={(event) => updateDraft("tags", event.target.value)}
                          placeholder="客户A 报价 合同"
                        />
                      </label>
                    </div>
                    <label>
                      备注
                      <textarea
                        value={draft.note}
                        onChange={(event) => updateDraft("note", event.target.value)}
                        rows={3}
                        placeholder="粘贴原始上下文或补充说明"
                      />
                    </label>
                  </TaskSettingsGroup>

                  <TaskSettingsGroup title="执行动作" summary={actionLabel}>
                    <label>
                      动作类型
                      <select
                        value={draft.launchAction.type}
                        onChange={(event) => updateDraftLaunchAction("type", event.target.value)}
                      >
                        {launchActionTypes.map((type) => (
                          <option key={type.value} value={type.value}>
                            {type.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {actionTarget && (
                      <label>
                        {actionTarget.label}
                        <input
                          required
                          pattern=".*\S.*"
                          value={draft.launchAction.target}
                          placeholder={actionTarget.placeholder}
                          onChange={(event) => updateDraftLaunchAction("target", event.target.value)}
                        />
                      </label>
                    )}
                  </TaskSettingsGroup>
                </div>
              </details>

              {draftAttachments.length > 0 && (
                <div className="attachment-list">
                  {draftAttachments.map((attachment) => (
                    <article className="attachment-item" key={attachment.id}>
                      {attachment.type === "image" && attachment.path.startsWith("data:image/") ? (
                        <img className="attachment-thumb" src={attachment.path} alt="" />
                      ) : (
                        <Paperclip size={16} />
                      )}
                      <div>
                        <strong>{attachment.name}</strong>
                        <span>{attachment.type === "image" ? "图片" : "文件"}</span>
                      </div>
                      <div className="attachment-item-actions">
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => previewAttachment(attachment)}
                          title="预览附件"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          className="icon-button danger"
                          type="button"
                          onClick={() => removeDraftAttachment(attachment.id)}
                          title="移除附件"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <div className="capture-controls">
                <button className="secondary-button" type="button" onClick={addDraftAttachments}>
                  <Paperclip size={16} /> 附件
                </button>
                <button className="secondary-button" type="button" onClick={pasteClipboardImages}>
                  <ClipboardList size={16} /> 粘贴图片
                </button>
                <button className="primary-button" type="submit" disabled={!draft.title.trim()}>
                  {editingId ? "保存修改" : "创建任务"}
                </button>
              </div>
            </form>
            <div
              className={`drop-capture ${isDraggingText ? "is-active" : ""}`}
              onDragLeave={handleTextDragLeave}
              onDragOver={handleTextDragOver}
              onDrop={handleTextDrop}
            >
              <ClipboardList size={16} />
              拖入文本即可创建任务
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>候选任务池</h2>
              </div>
              <MessageSquareText size={20} />
            </div>

            <textarea
              className="wechat-input"
              value={wechatText}
              onChange={(event) => setWechatText(event.target.value)}
              rows={4}
              placeholder="粘贴微信内容，Sherlly 会挑出疑似待办"
            />
            <button className="secondary-button full-width" type="button" onClick={detectWechatTasks}>
              <ClipboardList size={18} />
              识别待办
            </button>

            <div className="candidate-list">
              {data.candidates.length === 0 ? (
                <EmptyState icon={<Megaphone size={22} />} text="暂无候选事项" />
              ) : (
                data.candidates.map((candidate) => (
                  <article className="candidate-item" key={candidate.id}>
                    <p>{candidate.text}</p>
                    {candidate.source === "企业微信应用" ? (
                      <span>
                        来源：企业微信应用 · 规则分析
                        {candidate.analysis?.owner ? " · 负责人：" + candidate.analysis.owner : ""}
                        {candidate.analysis?.dueAt ? " · 截止：" + formatDateTime(candidate.analysis.dueAt) : ""}
                      </span>
                    ) : null}
                    {(candidate.attachments || [])
                      .filter((attachment) => attachment.type === "image" && attachment.path.startsWith("data:image/"))
                      .map((attachment) => (
                        <img
                          key={attachment.id}
                          src={attachment.path}
                          alt={attachment.name}
                          style={{ maxWidth: "180px", maxHeight: "120px", borderRadius: "8px", objectFit: "cover" }}
                        />
                      ))}
                    <span>{formatDateTime(candidate.detectedAt)}</span>
                    <div className="candidate-actions">
                      <button type="button" onClick={() => confirmCandidate(candidate)}>
                        确认入库
                      </button>
                      <button type="button" onClick={() => dismissCandidate(candidate)}>
                        忽略
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
            {data.vaultCandidates.length > 0 ? (
              <section className="vault-candidate-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Sensitive Candidate</p>
                    <h3>疑似安全速记</h3>
                  </div>
                  <ShieldCheck size={18} />
                </div>
                <p className="profile-muted">只保留脱敏提示；确认后请在安全速记页面手动填写，系统不会自动保存原文。</p>
                {data.vaultCandidates.map((candidate) => (
                  <article className="candidate-item" key={candidate.id}>
                    <strong>{candidate.title}</strong>
                    <span>{candidate.hint}</span>
                    <button className="secondary-button" type="button" onClick={() => dismissVaultCandidate(candidate)}>
                      已审阅
                    </button>
                  </article>
                ))}
              </section>
            ) : null}
          </section>

        </aside>
        )}
      </div>

      {detailTask ? (
        <TaskDetailDialog
          task={detailTask}
          onClose={() => setDetailTaskId("")}
          onEdit={(task) => {
            setDetailTaskId("");
            editTask(task);
          }}
          onCopy={(task) => {
            setDetailTaskId("");
            copyTask(task);
          }}
          onAddToCalendar={downloadTaskCalendar}
          onGenerateFollowUpDraft={generateTaskFollowUpDraft}
          onConfirmFollowUp={confirmTaskFollowUp}
          onPreviewAttachment={previewAttachment}
          now={currentTime}
        />
      ) : null}

      {attachmentPreview ? (
        <AttachmentPreviewDialog
          preview={attachmentPreview}
          onClose={() => setAttachmentPreview(null)}
          onOpen={openTaskAttachment}
        />
      ) : null}
    </main>
  );
}

function ExternalConnectionsPanel({
  accountId,
  cloudEnabled,
  refreshData,
  connections = [],
  googleCalendarEvents = [],
  googleCalendarMessage = "",
  googleCalendarStatus = {},
  isGoogleCalendarBusy = false,
  onAdd,
  onConnectGoogle,
  onGrant,
  onRefreshGoogle,
  onRevoke,
  onDisconnectGoogle,
}) {
  const [selectedProvider, setSelectedProvider] = useState(externalConnectionProviders[0]?.value || "");

  return (
    <div className="external-connections-panel">
      <div className="section-toolbar profile-toolbar">
        <div>
          <p className="eyebrow">External Access</p>
          <h2>外部连接</h2>
        </div>
        <ShieldCheck size={20} />
      </div>

      <section className="external-connection-notice" role="status">
        <ShieldCheck size={18} />
        <p>企业微信和 Google Calendar 提供独立接入入口；其他来源目前仅登记授权范围。第三方凭据仅在服务端处理。</p>
      </section>

      <WeComConnectionPanel key={accountId || "guest"} accountId={accountId}
        cloudEnabled={cloudEnabled} refreshData={refreshData} />

      <section className="profile-card external-connection-register">
        <div>
          <strong>登记连接意向</strong>
          <p className="profile-muted">先选择数据来源，确认后再进入后续 provider 接入评审。</p>
        </div>
        <div className="external-connection-register-actions">
          <label>
            数据来源
            <select value={selectedProvider} onChange={(event) => setSelectedProvider(event.target.value)}>
              {externalConnectionProviders.map((provider) => (
                <option key={provider.value} value={provider.value}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>
          <button className="primary-button" type="button" onClick={() => onAdd(selectedProvider)}>
            <Plus size={17} />
            登记授权范围
          </button>
        </div>
      </section>

      <div className="external-connection-grid">
        {externalConnectionProviders.map((provider) => {
          const isGoogle = provider.value === "google-calendar";
          const connection = connections.find((item) => item.provider === provider.value);
          const isGoogleConnected = isGoogle && googleCalendarStatus.connected;
          const effectiveConnection = isGoogleConnected
            ? { ...(connection || {}), status: "connected", updatedAt: googleCalendarStatus.updatedAt || connection?.updatedAt || "" }
            : connection;
          const status = externalConnectionStatuses.find((item) => item.value === effectiveConnection?.status);

          return (
            <article className="profile-card external-connection-card" key={provider.value}>
              <div className="external-connection-card-heading">
                <div>
                  <strong>{provider.label}</strong>
                  <span>{provider.category === "calendar" ? "日历" : provider.category === "mail" ? "邮件" : "消息"}</span>
                </div>
                <em className={`external-connection-status ${effectiveConnection ? `is-${effectiveConnection.status}` : "is-unregistered"}`}>
                  {status?.label || "未登记"}
                </em>
              </div>
              <p>{provider.purpose}</p>
              <div className="external-connection-scopes">
                {provider.scopes.map((scope) => <code key={scope}>{scope}</code>)}
              </div>
              {effectiveConnection?.consentGrantedAt ? <small>确认于 {formatDateTime(effectiveConnection.consentGrantedAt)}</small> : null}
              {effectiveConnection?.updatedAt && isGoogleConnected ? <small>最近读取于 {formatDateTime(effectiveConnection.updatedAt)}</small> : null}
              {effectiveConnection?.revokedAt ? <small>撤销于 {formatDateTime(effectiveConnection.revokedAt)}</small> : null}
              {isGoogle && googleCalendarMessage ? <p className="external-connection-message">{googleCalendarMessage}</p> : null}
              {isGoogle && isGoogleConnected && googleCalendarEvents.length > 0 ? (
                <div className="google-calendar-event-list">
                  {googleCalendarEvents.map((event) => (
                    <div className="google-calendar-event" key={event.id || `${event.title}-${event.startAt}`}>
                      <strong>{event.title}</strong>
                      <span>{event.allDay ? "全天" : formatDateTime(event.startAt)}{event.endAt ? ` · ${formatDateTime(event.endAt)}` : ""}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="external-connection-actions">
                {!connection || connection.status === "revoked" ? (
                  <button className="secondary-button" type="button" onClick={() => onAdd(provider.value)}>
                    <Plus size={16} />
                    重新登记
                  </button>
                ) : null}
                {connection?.status === "consent-required" ? (
                  <button className="primary-button" type="button" onClick={() => onGrant(connection)}>
                    <CheckCircle2 size={16} />
                    我已确认范围
                  </button>
                ) : null}
                {isGoogle && connection?.status === "consent-granted" && !isGoogleConnected ? (
                  <button className="primary-button" type="button" onClick={onConnectGoogle} disabled={isGoogleCalendarBusy}>
                    <ShieldCheck size={16} />
                    {isGoogleCalendarBusy ? "连接中" : "连接 Google Calendar"}
                  </button>
                ) : null}
                {isGoogle && isGoogleConnected ? (
                  <>
                    <button className="secondary-button" type="button" onClick={onRefreshGoogle} disabled={isGoogleCalendarBusy}>
                      <CalendarClock size={16} />
                      {isGoogleCalendarBusy ? "读取中" : "刷新会议预览"}
                    </button>
                    <button className="secondary-button" type="button" onClick={() => onDisconnectGoogle(connection)} disabled={isGoogleCalendarBusy}>
                      <X size={16} />
                      断开连接
                    </button>
                  </>
                ) : null}
                {connection && connection.status !== "revoked" && !(isGoogle && isGoogleConnected) ? (
                  <button className="secondary-button" type="button" onClick={() => onRevoke(connection)}>
                    <X size={16} />
                    撤销登记
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function ProfilePanel({
  account,
  diagnostics,
  draft,
  isUsernameSaving,
  importPreview,
  isSubmitting,
  onApplyImport,
  onExportData,
  onImportDataFile,
  onRunDiagnostics,
  onSubmit,
  onSubmitUsername,
  onUpdate,
  onUpdateUsername,
  portabilityStatus,
  status,
  syncStatus,
  usernameDraft,
  usernameStatus,
}) {
  return (
    <div className="profile-panel">
      <div className="section-toolbar profile-toolbar">
        <div>
          <p className="eyebrow">Account</p>
          <h2>个人信息</h2>
        </div>
        <UserRound size={20} />
      </div>

      <div className="profile-grid-inner">
        <section className="profile-card">
          <strong>账号资料</strong>
          <dl className="account-details">
            <div>
              <dt>昵称</dt>
              <dd>{account?.displayName || account?.username || "未设置"}</dd>
            </div>
            <div>
              <dt>账号</dt>
              <dd>{account?.username || "未登录"}</dd>
            </div>
            <div>
              <dt>用户 ID</dt>
              <dd>{account?.id || "-"}</dd>
            </div>
          </dl>
        </section>

        <section className="profile-card">
          <strong>修改用户名</strong>
          <form className="password-form" onSubmit={onSubmitUsername}>
            <label>
              新用户名
              <input
                autoComplete="username"
                value={usernameDraft.nextUsername}
                onChange={(event) => onUpdateUsername("nextUsername", event.target.value)}
                placeholder="3-80 位"
              />
            </label>
            <label>
              当前密码
              <input
                autoComplete="current-password"
                type="password"
                value={usernameDraft.currentPassword}
                onChange={(event) => onUpdateUsername("currentPassword", event.target.value)}
              />
            </label>

            {usernameStatus?.message ? (
              <p className={`profile-message ${usernameStatus.type === "success" ? "is-success" : "is-error"}`} role="alert">
                {usernameStatus.message}
              </p>
            ) : null}

            <button className="primary-button" type="submit" disabled={isUsernameSaving}>
              <Save size={18} />
              {isUsernameSaving ? "保存中" : "保存用户名"}
            </button>
          </form>
        </section>

        <section className="profile-card">
          <strong>修改密码</strong>
          <form className="password-form" onSubmit={onSubmit}>
            <label>
              当前密码
              <input
                autoComplete="current-password"
                type="password"
                value={draft.currentPassword}
                onChange={(event) => onUpdate("currentPassword", event.target.value)}
              />
            </label>
            <label>
              新密码
              <input
                autoComplete="new-password"
                type="password"
                value={draft.nextPassword}
                onChange={(event) => onUpdate("nextPassword", event.target.value)}
                placeholder="至少 6 位"
              />
            </label>
            <label>
              确认新密码
              <input
                autoComplete="new-password"
                type="password"
                value={draft.confirmPassword}
                onChange={(event) => onUpdate("confirmPassword", event.target.value)}
              />
            </label>

            {status?.message ? (
              <p className={`profile-message ${status.type === "success" ? "is-success" : "is-error"}`} role="alert">
                {status.message}
              </p>
            ) : null}

            <button className="primary-button" type="submit" disabled={isSubmitting}>
              <KeyRound size={18} />
              {isSubmitting ? "保存中" : "保存新密码"}
            </button>
          </form>
        </section>

        <section className="profile-card profile-data-card">
          <strong>数据与备份</strong>
          <p className="profile-muted">
            {syncStatus?.lastSyncedAt ? `最近同步：${new Date(syncStatus.lastSyncedAt).toLocaleString("zh-CN")}` : "尚未完成云端同步"}
          </p>
          <div className="profile-data-actions">
            <button className="secondary-button" type="button" onClick={onExportData}>
              <Download size={16} />
              导出 JSON
            </button>
            <label className="secondary-button file-button">
              <Upload size={16} />
              校验导入
              <input type="file" accept="application/json,.json" onChange={onImportDataFile} />
            </label>
          </div>
          {importPreview ? (
            <div className="import-preview">
              <p>校验通过 · 导出于 {importPreview.exportedAt || "未知时间"}</p>
              <p>
                任务 {importPreview.statistics.tasks} · 提醒 {importPreview.statistics.reminders} · 工具 {importPreview.statistics.tools} · 保险箱 {importPreview.statistics.vaultItems}
              </p>
              <div className="profile-data-actions">
                <button className="secondary-button" type="button" onClick={() => onApplyImport("merge")}>
                  合并导入
                </button>
                <button className="danger-button" type="button" onClick={() => onApplyImport("replace")}>
                  替换导入
                </button>
              </div>
            </div>
          ) : null}
          {portabilityStatus?.message ? (
            <p className={`profile-message ${portabilityStatus.type === "success" ? "is-success" : "is-error"}`} role="alert">
              {portabilityStatus.message}
            </p>
          ) : null}
        </section>

        <section className="profile-card profile-data-card">
          <strong>本机诊断</strong>
          <p className="profile-muted">诊断只返回状态和占用数字，不上传 Token、密码、完整路径或保险箱明文。</p>
          <button className="secondary-button" type="button" onClick={onRunDiagnostics}>
            <ShieldCheck size={16} />
            运行诊断
          </button>
          {diagnostics ? (
            <dl className="diagnostics-list">
              <div><dt>通知权限</dt><dd>{diagnostics.notification}</dd></div>
              <div><dt>PWA Service Worker</dt><dd>{diagnostics.serviceWorker ? "已注册" : "未注册"}</dd></div>
              <div><dt>快捷键</dt><dd>{diagnostics.shortcut}</dd></div>
              <div><dt>同步状态</dt><dd>{diagnostics.syncStatus}</dd></div>
              <div><dt>本地占用</dt><dd>{Math.ceil(diagnostics.storageUsageBytes / 1024)} KB</dd></div>
            </dl>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function VaultPanel({
  compact = false,
  categoryFilter,
  cryptoSupported,
  draft,
  editingId,
  ftpClientPath,
  items,
  masterPassword,
  onAddAccount,
  onCancelEdit,
  onCategoryFilterChange,
  onCopyValue,
  onDeleteItem,
  onEditItem,
  onFtpClientPathChange,
  onLockItem,
  onMasterPasswordChange,
  onOpenTarget,
  onRemoveAccount,
  onSearchChange,
  onSubmit,
  onUnlockItem,
  onUpdateAccount,
  onUpdateDraft,
  searchQuery,
  stats,
  status,
  unlockedItems,
}) {
  const [isEditorExpanded, setIsEditorExpanded] = useState(false);
  const isEditorVisible = !compact || isEditorExpanded || Boolean(editingId);

  return (
    <div className={`vault-panel ${compact ? "is-compact" : ""}`}>
      <div className="section-toolbar vault-toolbar">
        <div>
          <p className="eyebrow">Secure Notes</p>
          <h2>安全速记</h2>
        </div>
        <ShieldCheck size={20} />
      </div>

      <section className="vault-guard">
        <div>
          <strong>保险箱主密码</strong>
          <p>主密码只用于本次加密/解锁，不会保存到本地或云端。忘记后无法解密旧内容。</p>
        </div>
        <div className="vault-guard-fields">
          <label>
            主密码
            <input
              type="password"
              value={masterPassword}
              onChange={(event) => onMasterPasswordChange(event.target.value)}
              placeholder="至少 6 位，用来加密和解锁"
            />
          </label>
          <label>
            FTP 客户端路径
            <input
              value={ftpClientPath}
              onChange={(event) => onFtpClientPathChange(event.target.value)}
              placeholder={DEFAULT_FTP_CLIENT_PATH}
            />
          </label>
        </div>
      </section>

      {!cryptoSupported ? (
        <p className="profile-message is-error">当前环境不支持 Web Crypto，暂时不能使用安全速记。</p>
      ) : null}

      {status.message ? (
        <p className={`profile-message vault-message is-${status.type || "success"}`} role="alert" aria-live="polite">
          {status.message}
        </p>
      ) : null}

      <div className="vault-grid">
        {compact ? (
          <button
            className="secondary-button vault-editor-toggle"
            type="button"
            aria-expanded={isEditorVisible}
            onClick={() => {
              if (editingId) onCancelEdit();
              setIsEditorExpanded(!isEditorVisible);
            }}
          >
            {isEditorVisible ? <X size={16} /> : <Plus size={16} />}
            {isEditorVisible ? "收起录入" : "新增安全速记"}
          </button>
        ) : null}
        <section className="vault-card vault-editor" hidden={!isEditorVisible}>
          <div className="vault-card-heading">
            <strong>{editingId ? "编辑安全速记" : "新增安全速记"}</strong>
            {editingId ? (
              <button className="icon-button" type="button" onClick={onCancelEdit} title="取消编辑">
                <X size={17} />
              </button>
            ) : null}
          </div>

          <form className="vault-form" onSubmit={onSubmit}>
            <div className="form-grid">
              <label>
                标题
                <input
                  value={draft.title}
                  onChange={(event) => onUpdateDraft("title", event.target.value)}
                  placeholder="例如：客户报价系统"
                />
              </label>
              <label>
                分类
                <select value={draft.category} onChange={(event) => onUpdateDraft("category", event.target.value)}>
                  {vaultCategories.map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="vault-account-editor">
              <div className="vault-account-editor-heading">
                <span>账号（同一网址可以加多个）</span>
                <button className="secondary-button" type="button" onClick={onAddAccount}>
                  <Plus size={15} />
                  再加一个账号
                </button>
              </div>

              {draft.accounts.map((account, index) => (
                <div className="vault-account-row" key={account.draftId}>
                  <div className="form-grid">
                    <label>
                      账号{draft.accounts.length > 1 ? ` ${index + 1}` : ""}
                      <input
                        value={account.username}
                        onChange={(event) => onUpdateAccount(account.draftId, "username", event.target.value)}
                        placeholder="用户名 / 邮箱 / 手机号"
                      />
                    </label>
                    <label>
                      密码 / Token
                      <input
                        type="password"
                        value={account.password}
                        onChange={(event) => onUpdateAccount(account.draftId, "password", event.target.value)}
                        placeholder="保存时会加密"
                      />
                    </label>
                  </div>
                  <div className="vault-account-row-extra">
                    <label>
                      账号备注
                      <input
                        value={account.note}
                        onChange={(event) => onUpdateAccount(account.draftId, "note", event.target.value)}
                        placeholder="管理员 / 测试号，可不填"
                      />
                    </label>
                    {draft.accounts.length > 1 ? (
                      <button
                        className="icon-button"
                        type="button"
                        onClick={() => onRemoveAccount(account.draftId)}
                        title="删除这个账号"
                      >
                        <X size={16} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <label>
              网址
              <input
                value={draft.url}
                onChange={(event) => onUpdateDraft("url", event.target.value)}
                placeholder="https://example.com"
              />
            </label>

            <label>
              标签
              <input
                value={draft.tags}
                onChange={(event) => onUpdateDraft("tags", event.target.value)}
                placeholder="客户 财务 常用"
              />
            </label>

            <label>
              备注
              <textarea
                value={draft.note}
                onChange={(event) => onUpdateDraft("note", event.target.value)}
                rows={3}
                placeholder="只写必要说明，保存后会加密"
              />
            </label>

            <button className="primary-button" type="submit" disabled={!cryptoSupported}>
              <Save size={17} />
              {editingId ? "重新加密保存" : "加密保存"}
            </button>
          </form>
        </section>

        <section className="vault-card">
          <div className="vault-card-heading">
            <strong>保险箱列表</strong>
            <span>
              {stats.total} 条 · 已解锁 {stats.unlocked}
            </span>
          </div>

          <div className="vault-filters">
            <label>
              搜索
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="标题、账号、标签"
              />
            </label>
            <label>
              分类
              <select value={categoryFilter} onChange={(event) => onCategoryFilterChange(event.target.value)}>
                <option value="all">全部分类</option>
                {vaultCategories.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="vault-list">
            {items.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={22} />} text="还没有安全速记" />
            ) : (
              items.map((item) => (
                <VaultItemCard
                  item={item}
                  key={item.id}
                  onCopyValue={onCopyValue}
                  onDeleteItem={onDeleteItem}
                  onEditItem={onEditItem}
                  onLockItem={onLockItem}
                  onOpenTarget={onOpenTarget}
                  onUnlockItem={onUnlockItem}
                  unlocked={unlockedItems[item.id]}
                />
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function VaultItemCard({ item, onCopyValue, onDeleteItem, onEditItem, onLockItem, onOpenTarget, onUnlockItem, unlocked }) {
  const category = vaultCategories.find((option) => option.value === item.category) || vaultCategories[vaultCategories.length - 1];
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const unlockedAccounts = Array.isArray(unlocked?.accounts) ? unlocked.accounts : [];
  const hasOpenTarget = Boolean(unlocked && (unlocked.url || item.category === "ftp"));
  const openButtonLabel = isFtpVaultTarget(item, unlocked?.url) ? "打开 FTP" : "打开网址";

  return (
    <article className="vault-item">
      <div className="vault-item-heading">
        <div>
          <strong>{item.title}</strong>
          <span>{category.label}</span>
        </div>
        <button className="secondary-button" type="button" onClick={() => (unlocked ? onLockItem(item.id) : onUnlockItem(item))}>
          <ShieldCheck size={15} />
          {unlocked ? "隐藏" : "解锁"}
        </button>
      </div>

      {unlocked ? (
        <div className="vault-account-list">
          {unlockedAccounts.length === 0 ? (
            <p className="vault-account-empty">这条速记没有保存账号，只有网址或备注。</p>
          ) : (
            unlockedAccounts.map((account, index) => (
              <div className="vault-account-item" key={index}>
                <div className="vault-account-main">
                  <strong>{account.username || "未填写"}</strong>
                  <span>{account.password ? maskSecretValue(account.password, 0, 0) : "无密码"}</span>
                  {account.note ? <em>{account.note}</em> : null}
                </div>
                <div className="vault-account-copy">
                  <button type="button" onClick={() => onCopyValue(item, index, "username", "账号")} disabled={!account.username}>
                    <Copy size={13} />
                    账号
                  </button>
                  <button type="button" onClick={() => onCopyValue(item, index, "password", "密码")} disabled={!account.password}>
                    <Copy size={13} />
                    密码
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {!unlocked || unlocked.url || unlocked.note ? (
        <dl className="vault-fields">
          {!unlocked ? (
            <>
              <div>
                <dt>账号</dt>
                <dd>{item.usernameHint || "未填写"}</dd>
              </div>
              <div>
                <dt>密码</dt>
                <dd>已加密</dd>
              </div>
            </>
          ) : null}
          {unlocked?.url ? (
            <div>
              <dt>网址</dt>
              <dd>{unlocked.url}</dd>
            </div>
          ) : null}
          {unlocked?.note ? (
            <div>
              <dt>备注</dt>
              <dd>{unlocked.note}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {tags.length > 0 ? (
        <div className="tag-list">
          {tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
      ) : null}

      <div className="vault-item-actions">
        {hasOpenTarget ? (
          <button type="button" onClick={() => onOpenTarget(item)}>
            <ExternalLink size={15} />
            {openButtonLabel}
          </button>
        ) : null}
        <button type="button" onClick={() => onEditItem(item)}>
          编辑
        </button>
        <button className="danger" type="button" onClick={() => onDeleteItem(item)}>
          删除
        </button>
      </div>
    </article>
  );
}

function sanitizeNoteHtml(value) {
  const parser = new DOMParser();
  const document = parser.parseFromString(String(value || ""), "text/html");
  const allowed = new Set(["P", "DIV", "BR", "STRONG", "B", "EM", "I", "U", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "H2", "H3"]);
  document.body.querySelectorAll("script,style,iframe,object,embed,svg,math").forEach((element) => element.remove());
  [...document.body.querySelectorAll("*")].reverse().forEach((element) => {
    if (!allowed.has(element.tagName)) {
      element.replaceWith(...element.childNodes);
      return;
    }
    [...element.attributes].forEach((attribute) => element.removeAttribute(attribute.name));
  });
  return document.body.innerHTML;
}

function NotebookPanel({ notes, selectedNoteId, onSelectNote, onCreateNote, onSaveNote, onDeleteNote, onAddAttachments, onPreviewAttachment, onOpenAttachment }) {
  const selectedNote = notes.find((note) => note.id === selectedNoteId) || null;
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [status, setStatus] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const editorRef = useRef(null);

  useEffect(() => {
    setTitle(selectedNote?.title || "");
    setContent(selectedNote?.content || "");
    setAttachments(normalizeAttachments(selectedNote?.attachments));
    setStatus("");
    setIsDirty(false);
    if (editorRef.current) {
      const nextContent = sanitizeNoteHtml(selectedNote?.content || "");
      // Autosave updates updatedAt; keep identical DOM nodes so the caret stays put.
      if (editorRef.current.innerHTML !== nextContent) {
        editorRef.current.innerHTML = nextContent;
      }
    }
  }, [selectedNote?.id, selectedNote?.updatedAt]);

  function saveNote() {
    if (!selectedNote || !isDirty) return;
    onSaveNote({
      ...selectedNote,
      title: title.trim() || "未命名笔记",
      content: sanitizeNoteHtml(content),
      attachments,
      updatedAt: new Date().toISOString(),
    });
    setStatus("已保存");
    setIsDirty(false);
  }

  useEffect(() => {
    if (!selectedNote || !isDirty) return undefined;
    const timer = window.setTimeout(() => saveNote(), 700);
    return () => window.clearTimeout(timer);
  }, [attachments, content, isDirty, selectedNote, title]);

  function format(command) {
    editorRef.current?.focus();
    document.execCommand(command, false);
    setContent(editorRef.current?.innerHTML || "");
  }

  function handlePaste(event) {
    const text = event.clipboardData?.getData("text/plain");
    const html = event.clipboardData?.getData("text/html");
    if (!text || html) return;
    event.preventDefault();
    const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r\n?|\n/g, "<br>");
    document.execCommand("insertHTML", false, escaped);
    setContent(editorRef.current?.innerHTML || "");
    setStatus("");
    setIsDirty(true);
  }

  async function addAttachments() {
    const next = await onAddAttachments();
    if (next.length) {
      setAttachments((current) => normalizeAttachments([...current, ...next]));
      setIsDirty(true);
    }
  }

  return (
    <section className="notebook-panel">
      <div className="notebook-list-panel">
        <div className="section-toolbar notebook-list-heading">
          <div><p className="eyebrow">Notebook</p><h2>笔记本</h2></div>
          <button className="primary-button" type="button" onClick={() => { saveNote(); onCreateNote(); }}><Plus size={16} />新建</button>
        </div>
        <div className="notebook-list">
          {notes.length ? notes.map((note) => (
            <button className={`notebook-list-item ${note.id === selectedNote?.id ? "is-active" : ""}`} key={note.id} type="button" onClick={() => { saveNote(); onSelectNote(note.id); }}>
              <strong>{note.title || "未命名笔记"}</strong>
              <span>{formatDateTime(note.updatedAt || note.createdAt)}</span>
            </button>
          )) : <EmptyState icon={<BookOpen size={22} />} text="还没有笔记，点“新建”开始记录。" />}
        </div>
      </div>
      <div className="notebook-editor-panel">
        {selectedNote ? <>
          <div className="notebook-editor-heading">
            <input className="notebook-title-input" aria-label="笔记标题" placeholder="笔记标题" value={title} onChange={(event) => { setTitle(event.target.value); setStatus(""); setIsDirty(true); }} />
            <div className="notebook-actions">
              <span role="status">{status}</span>
              <button className="primary-button" type="button" onClick={saveNote}><Save size={16} />保存</button>
              <button className="icon-button" type="button" title="删除笔记" onClick={() => {
                if (window.confirm("确定删除这条笔记吗？")) onDeleteNote(selectedNote.id);
              }}><Trash2 size={16} /></button>
            </div>
          </div>
          <div className="notebook-format-toolbar" aria-label="富文本格式">
            <button type="button" onClick={() => format("bold")}><strong>B</strong></button>
            <button type="button" onClick={() => format("italic")}><em>I</em></button>
            <button type="button" onClick={() => format("insertUnorderedList")}>• 列表</button>
            <button type="button" onClick={() => format("insertOrderedList")}>1. 列表</button>
            <button type="button" onClick={addAttachments}><Paperclip size={15} />添加附件</button>
          </div>
          <div
            className="notebook-rich-editor"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-label="笔记内容"
            aria-multiline="true"
            ref={editorRef}
            onPaste={handlePaste}
            onInput={(event) => { setContent(event.currentTarget.innerHTML); setStatus(""); setIsDirty(true); }}
          />
          {attachments.length ? <div className="notebook-attachments" aria-label="笔记附件">
            {attachments.map((attachment) => <div className="notebook-attachment" key={attachment.id}>
              {attachment.type === "image" ? <ImageIcon size={16} /> : <Paperclip size={16} />}
              <span>{attachment.name}</span>
              <button type="button" onClick={() => onPreviewAttachment(attachment)}>预览</button>
              <button type="button" onClick={() => onOpenAttachment(attachment)}>打开</button>
              <button className="icon-button" type="button" title="移除附件" onClick={() => { setAttachments((current) => current.filter((item) => item.id !== attachment.id)); setIsDirty(true); }}><X size={14} /></button>
            </div>)}
          </div> : null}
        </> : <EmptyState icon={<FileText size={22} />} text="选择一条笔记，或新建笔记开始记录。" />}
      </div>
    </section>
  );
}

function WorkMemoryPanel({ habits = [], memory, onDeleteHabit, onHabitsChange, onViewTask }) {
  const [habitDraft, setHabitDraft] = useState({ title: "", detail: "" });
  const metrics = [
    { label: "任务样本", value: memory.metrics?.taskSamples || 0 },
    { label: "联系人", value: memory.metrics?.contacts || 0 },
    { label: "排期规律", value: memory.metrics?.schedulePatterns || 0 },
    { label: "项目", value: memory.metrics?.projects || 0 },
  ];
  const staleWarnings = Array.isArray(memory.staleWarnings) ? memory.staleWarnings : [];

  return (
    <div className="memory-panel">
      <div className="section-toolbar memory-toolbar">
        <div>
          <p className="eyebrow">Long Memory</p>
          <h2>长期记忆</h2>
        </div>
        <Wand2 size={20} />
      </div>

      <section className="ai-answer-card memory-summary">
        <div className="ai-answer-heading">
          <div>
            <span>工作习惯库</span>
            <strong>联系人、项目和排期规律</strong>
          </div>
          <em>{formatDateTime(memory.generatedAt)}</em>
        </div>
        <p>从历史任务里沉淀可复用线索，帮助判断谁需要提前确认、哪些项目当前积压、哪些事项容易集中在固定日期。</p>
        <div className="report-metrics memory-metrics">
          {metrics.map((metric) => (
            <span key={metric.label}>
              {metric.label} {metric.value}
            </span>
          ))}
        </div>
      </section>

      {staleWarnings.length > 0 ? (
        <section className="organizing-panel" aria-label="长期未动任务预警">
          <div className="organizing-heading">
            <div>
              <p className="eyebrow">Stale Tasks</p>
              <h3><AlertTriangle size={18} />长期未动任务</h3>
            </div>
            <span>{staleWarnings.length} 条预警</span>
          </div>
          <div className="organizing-list">
            {staleWarnings.map((warning) => (
              <article key={warning.task.id} className="organizing-card stale">
                <div className="organizing-card-heading">
                  <strong>{warning.task.title}</strong>
                  <span>{warning.daysSinceUpdate} 天</span>
                </div>
                <p>{warning.warning}</p>
                <button className="secondary-button" type="button" onClick={() => onViewTask(warning.task)}>
                  查看详情
                </button>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <div className="memory-grid">
        <MemoryStatsSection
          emptyText="暂无联系人习惯"
          items={memory.contacts || []}
          onViewTask={onViewTask}
          title="联系人习惯"
        />
        <MemoryPatternSection
          items={memory.schedulePatterns || []}
          onViewTask={onViewTask}
        />
        <MemoryStatsSection
          emptyText="暂无项目记忆"
          items={memory.projects || []}
          onViewTask={onViewTask}
          title="项目记忆"
        />
      </div>
      <section className="report-section memory-section habit-library-section">
        <div className="section-toolbar">
          <div>
            <p className="eyebrow">Editable Memory</p>
            <h3>可编辑工作习惯</h3>
          </div>
          <Wand2 size={18} />
        </div>
        <form
          className="habit-form"
          onSubmit={(event) => {
            event.preventDefault();
            const title = habitDraft.title.trim();
            if (!title) return;
            onHabitsChange([
              ...habits,
              { id: createId("habit"), title, detail: habitDraft.detail.trim(), updatedAt: new Date().toISOString() },
            ]);
            setHabitDraft({ title: "", detail: "" });
          }}
        >
          <input
            value={habitDraft.title}
            onChange={(event) => setHabitDraft((current) => ({ ...current, title: event.target.value }))}
            placeholder="例如：客户报价先让同事复核"
          />
          <input
            value={habitDraft.detail}
            onChange={(event) => setHabitDraft((current) => ({ ...current, detail: event.target.value }))}
            placeholder="补充触发条件或执行方式"
          />
          <button className="secondary-button" type="submit">
            <Plus size={16} />
            添加习惯
          </button>
        </form>
        {habits.length === 0 ? (
          <EmptyState icon={<Wand2 size={22} />} text="还没有手动维护的工作习惯" />
        ) : (
          <div className="habit-list">
            {habits.map((habit) => (
              <article className="habit-item" key={habit.id}>
                <div>
                  <strong>{habit.title}</strong>
                  {habit.detail ? <p>{habit.detail}</p> : null}
                </div>
                <button className="icon-button danger" type="button" onClick={() => onDeleteHabit(habit.id)} title="删除习惯">
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function MemoryStatsSection({ emptyText, items, onViewTask, title }) {
  return (
    <article className="report-section memory-section">
      <strong>{title}</strong>
      {items.length === 0 ? (
        <EmptyState icon={<Wand2 size={22} />} text={emptyText} />
      ) : (
        <div className="memory-list">
          {items.map((item) => (
            <section className="memory-card" key={item.name}>
              <div className="memory-card-heading">
                <strong>{item.name}</strong>
                <span>{item.total} 件</span>
              </div>
              <div className="memory-meta">
                <span>未完成 {item.active}</span>
                <span>完成 {item.completed}</span>
                <span>等待 {item.waiting}</span>
                <span>逾期 {item.overdue}</span>
                <span>高优先级 {item.high}</span>
                {item.latestAt ? <span>最近 {formatDateTime(item.latestAt)}</span> : null}
              </div>
              <MemoryTaskList tasks={item.tasks || []} onViewTask={onViewTask} />
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

function MemoryPatternSection({ items, onViewTask }) {
  return (
    <article className="report-section memory-section">
      <strong>排期规律</strong>
      {items.length === 0 ? (
        <EmptyState icon={<CalendarClock size={22} />} text="暂无稳定排期规律" />
      ) : (
        <div className="memory-list">
          {items.map((item) => (
            <section className="memory-card" key={item.title}>
              <div className="memory-card-heading">
                <strong>{item.title}</strong>
                <span>{item.total} 次</span>
              </div>
              <p>{item.detail}</p>
              <MemoryTaskList tasks={item.tasks || []} onViewTask={onViewTask} />
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

function MemoryTaskList({ onViewTask, tasks }) {
  if (tasks.length === 0) {
    return null;
  }

  return (
    <div className="organizing-task-list memory-task-list">
      {tasks.map((task) => (
        <OrganizingTaskButton key={task.id} onViewTask={onViewTask} task={task} />
      ))}
    </div>
  );
}
function AiWorkspacePanel({
  answer,
  draftQuestion,
  onAskPreset,
  onPreviewAttachment,
  onQuestionChange,
  onSubmitQuestion,
  onViewTask,
  question,
}) {
  const metrics = [
    answer.metrics?.matched != null ? { label: "相关", value: answer.metrics.matched } : null,
    { label: "未完成", value: answer.metrics?.active || 0 },
    { label: "逾期", value: answer.metrics?.overdue || 0 },
    { label: "等待他人", value: answer.metrics?.waiting || 0 },
    { label: "已完成", value: answer.metrics?.completed || 0 },
  ].filter(Boolean);
  const hasDraftChanges = draftQuestion.trim() !== question.trim();
  const answerTips = Array.isArray(answer.tips) ? answer.tips : [];
  const AnswerIntentIcon = assistantIntentIcons[answer.intent] || null;
  const answerKeywords = Array.isArray(answer.keywords) ? answer.keywords : [];

  function handleSubmit(event) {
    event.preventDefault();
    onSubmitQuestion(draftQuestion);
  }

  return (
    <div className="ai-workspace-panel">
      <div className="section-toolbar ai-workspace-toolbar">
        <div>
          <p className="eyebrow">AI Workspace</p>
          <h2>AI工作台</h2>
        </div>
        <MessageSquareText size={20} />
      </div>

      <form className="ai-question-box" onSubmit={handleSubmit}>
        <MessageSquareText size={18} />
        <input
          aria-label="AI工作台问题"
          value={draftQuestion}
          onChange={(event) => onQuestionChange(event.target.value)}
          placeholder="直接问：现在先做什么、合同进展如何、有哪些风险"
        />
        <button className="primary-button" type="submit">
          <Search size={16} />
          {hasDraftChanges ? "重新分析" : "分析"}
        </button>
      </form>

      <div className="ai-presets" aria-label="常用问题">
        {assistantQuestionPresets.map((preset) => (
          <button
            className={preset === question && !hasDraftChanges ? "is-active" : ""}
            key={preset}
            type="button"
            onClick={() => onAskPreset(preset)}
          >
            {preset}
          </button>
        ))}
      </div>

      <section className="ai-answer-card">
        <div className="ai-answer-heading">
          <div>
            <span>{answer.label}</span>
            <strong>
              {AnswerIntentIcon ? <AnswerIntentIcon size={18} /> : null}
              {answer.title}
            </strong>
          </div>
          <em>{formatDateTime(answer.generatedAt)}</em>
        </div>
        <div className="ai-answer-context" aria-label="AI工作台解析依据">
          <span>按“{answer.usedQuery || question}”分析</span>
          {hasDraftChanges ? <span className="is-pending">输入已修改，点重新分析更新结果</span> : null}
          {answerKeywords.map((keyword) => (
            <span key={keyword}>识别：{keyword}</span>
          ))}
          {answer.isFallback ? <span className="is-warning">未识别明确对象</span> : null}
        </div>
        <p>{answer.summary}</p>
        {answerTips.length > 0 ? (
          <div className="ai-answer-tips">
            {answerTips.map((tip) => (
              <span key={tip}>{tip}</span>
            ))}
          </div>
        ) : null}
        <div className="report-metrics">
          {metrics.map((metric) => (
            <span key={metric.label}>
              {metric.label} {metric.value}
            </span>
          ))}
        </div>
      </section>

      <div className="ai-workspace-grid">
        <article className="report-section">
          <strong>{answer.taskSectionTitle}</strong>
          <ReportTaskList
            emptyText="没有匹配到任务。"
            onPreviewAttachment={onPreviewAttachment}
            onViewTask={onViewTask}
            tasks={answer.primaryTasks || []}
          />
        </article>

        <AiProjectGroups groups={answer.projectGroups || []} onViewTask={onViewTask} />
      </div>

      <div className="ai-workspace-grid secondary">
        <AiMemoryHints hints={answer.memoryHints || []} />
        <AiRecentLogs logs={answer.recentLogs || []} />
      </div>
    </div>
  );
}

function AiProjectGroups({ groups, onViewTask }) {
  return (
    <article className="report-section">
      <strong>项目归类</strong>
      {groups.length === 0 ? (
        <EmptyState icon={<ClipboardList size={22} />} text="暂无可归类项目" />
      ) : (
        <div className="ai-project-list">
          {groups.map((group) => (
            <section className="ai-project-group" key={group.name}>
              <div className="ai-project-heading">
                <strong>{group.name}</strong>
                <span>{group.total} 件</span>
              </div>
              <div className="ai-project-meta">
                <span>高优先级 {group.high}</span>
                <span>逾期 {group.overdue}</span>
                <span>等待 {group.waiting}</span>
              </div>
              <div className="organizing-task-list">
                {group.tasks.map((task) => (
                  <OrganizingTaskButton key={task.id} onViewTask={onViewTask} task={task} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

function AiMemoryHints({ hints }) {
  return (
    <article className="report-section">
      <strong>工作记忆</strong>
      {hints.length === 0 ? (
        <EmptyState icon={<Wand2 size={22} />} text="暂无稳定记忆线索" />
      ) : (
        <div className="ai-memory-list">
          {hints.map((hint) => (
            <section className="ai-memory-item" key={`${hint.title}:${hint.detail}`}>
              <strong>{hint.title}</strong>
              <p>{hint.detail}</p>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

function AiRecentLogs({ logs }) {
  return (
    <article className="report-section">
      <strong>最近日志</strong>
      {logs.length === 0 ? (
        <EmptyState icon={<FileText size={22} />} text="没有匹配日志" />
      ) : (
        <div className="log-list compact">
          {logs.map((log) => (
            <article className="log-item" key={log.id}>
              <strong>{log.action}</strong>
              <span>{formatDateTime(log.createdAt)}</span>
              <p>{log.taskTitle || log.detail}</p>
            </article>
          ))}
        </div>
      )}
    </article>
  );
}

function AuthScreen({
  draft,
  error,
  isSubmitting,
  mode,
  onModeChange,
  onSubmit,
  onTurnstileChange,
  onTurnstileError,
  onUpdate,
  turnstileResetKey,
  turnstileSiteKey,
  turnstileToken,
}) {
  const isRegister = mode === "register";
  const requiresTurnstile = Boolean(turnstileSiteKey);

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-label="Sherlly 账号登录">
        <div className="auth-heading">
          <div>
            <p className="eyebrow">Sherlly Assistant</p>
            <h1>{isRegister ? "创建账号" : "账号登录"}</h1>
          </div>
          <UserRound size={22} />
        </div>

        <div className="segmented-control compact auth-mode" aria-label="登录模式">
          <button
            className={!isRegister ? "is-active" : ""}
            type="button"
            onClick={() => onModeChange("login")}
          >
            登录
          </button>
          <button
            className={isRegister ? "is-active" : ""}
            type="button"
            onClick={() => onModeChange("register")}
          >
            注册
          </button>
        </div>

        <form className="auth-form" onSubmit={onSubmit}>
          <label>
            账号
            <input
              autoComplete="username"
              autoFocus
              value={draft.username}
              onChange={(event) => onUpdate("username", event.target.value)}
              placeholder="用户名或昵称"
            />
          </label>

          {isRegister ? (
            <label>
              昵称
              <input
                autoComplete="name"
                value={draft.displayName}
                onChange={(event) => onUpdate("displayName", event.target.value)}
                placeholder="Sherlly"
              />
            </label>
          ) : null}

          <label>
            密码
            <input
              autoComplete={isRegister ? "new-password" : "current-password"}
              type="password"
              value={draft.password}
              onChange={(event) => onUpdate("password", event.target.value)}
              placeholder="至少 6 位"
            />
          </label>

          {error ? (
            <p className="auth-error" role="alert">
              {error}
            </p>
          ) : null}

          {requiresTurnstile ? (
            <TurnstileChallenge
              disabled={isSubmitting}
              onError={onTurnstileError}
              onTokenChange={onTurnstileChange}
              resetKey={turnstileResetKey}
              siteKey={turnstileSiteKey}
            />
          ) : null}

          <button className="primary-button full-width" type="submit" disabled={isSubmitting || (requiresTurnstile && !turnstileToken)}>
            <LogIn size={18} />
            {isSubmitting ? "处理中" : isRegister ? "注册并登录" : "登录"}
          </button>
        </form>
      </section>
    </main>
  );
}

function TurnstileChallenge({ disabled, onError, onTokenChange, resetKey, siteKey }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef("");

  useEffect(() => {
    let isCancelled = false;
    let retryTimer = 0;

    function clearWidget() {
      if (widgetIdRef.current && window.turnstile?.remove) {
        window.turnstile.remove(widgetIdRef.current);
      }

      widgetIdRef.current = "";
    }

    function renderWidget() {
      if (isCancelled || !containerRef.current) {
        return;
      }

      if (!window.turnstile?.render) {
        retryTimer = window.setTimeout(renderWidget, 160);
        return;
      }

      clearWidget();
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action: "login",
        callback(token) {
          onTokenChange(token);
        },
        "expired-callback"() {
          onTokenChange("");
          onError("人类验证已过期，请重新验证");
        },
        "error-callback"() {
          onTokenChange("");
          onError("人类验证加载失败，请稍后重试");
        },
      });
    }

    onTokenChange("");
    renderWidget();

    return () => {
      isCancelled = true;
      window.clearTimeout(retryTimer);
      clearWidget();
    };
  }, [onError, onTokenChange, resetKey, siteKey]);

  return (
    <div className="turnstile-field" aria-busy={disabled ? "true" : "false"}>
      <div ref={containerRef} />
    </div>
  );
}

function UpdateBanner({ isBusy, onDismiss, onDownload, onRetry, status }) {
  const latestVersion = status.latestVersion ? ` ${status.latestVersion}` : "";
  const isDownloading = status.state === "downloading";
  const isInstalling = status.state === "installing";
  const isError = status.state === "error";
  const isDownloaded = status.state === "downloaded";
  const canDismiss = !isDownloading && !isInstalling;
  const title = isError
    ? "自动更新检查失败"
    : isInstalling
      ? "正在安装更新"
      : isDownloading
        ? "正在下载更新"
        : isDownloaded
          ? "更新已下载"
          : `发现新版本${latestVersion}`;
  const description = isError
    ? status.message || "暂时无法获取更新信息。"
    : isInstalling
      ? "应用会自动重启并完成安装。"
      : isDownloading
        ? `下载进度 ${status.progress}%`
        : isDownloaded
          ? "应用即将重启并安装更新。"
          : `当前版本 ${status.currentVersion || "未知"}，点击后会下载并自动安装。`;

  return (
    <section className={`update-banner ${isError ? "is-error" : ""}`} role="status" aria-live="polite">
      <div className="update-banner-icon">
        {isError ? <RefreshCw size={18} /> : <Download size={18} />}
      </div>
      <div className="update-banner-content">
        <strong>{title}</strong>
        <p>{description}</p>
        {isDownloading || isInstalling ? (
          <div className="update-progress" aria-label={`更新下载进度 ${status.progress}%`}>
            <span style={{ width: `${status.progress}%` }} />
          </div>
        ) : null}
      </div>
      <div className="update-banner-actions">
        {isError ? (
          <button className="secondary-button" type="button" onClick={onRetry} disabled={isBusy}>
            <RefreshCw size={16} />
            重试
          </button>
        ) : status.state === "available" ? (
          <button className="primary-button" type="button" onClick={onDownload} disabled={isBusy}>
            <Download size={16} />
            {isBusy ? "准备中" : "下载并安装"}
          </button>
        ) : null}
        {canDismiss ? (
          <button className="icon-button" type="button" onClick={onDismiss} title="关闭更新提示">
            <X size={16} />
          </button>
        ) : null}
      </div>
    </section>
  );
}

function formatSlotStartTime(slot) {
  return `${String(slot.startHour).padStart(2, "0")}:00`;
}

function getDailyProgressNextHint(progress) {
  if (progress.available > 0 || progress.isReached || !progress.nextSlot) {
    return "";
  }

  return `下次 ${progress.nextSlot.label} ${formatSlotStartTime(progress.nextSlot)}`;
}

function DailyProgressBadge({ progress }) {
  const nextHint = getDailyProgressNextHint(progress);

  return (
    <div className={`daily-progress ${progress.isReached ? "is-complete" : ""}`}>
      <span>{progress.isScheduledDate === false ? "今日无安排" : "今日进度"}</span>
      <strong>
        {progress.done}/{progress.target}
      </strong>
      {progress.missed > 0 ? <em>错过 {progress.missed}</em> : null}
      {nextHint ? <em className="daily-progress-next">{nextHint}</em> : null}
    </div>
  );
}

function Metric({ icon, label, value, tone = "default" }) {
  return (
    <article className={`metric-card tone-${tone}`}>
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div className="empty-state">
      {icon}
      <span>{text}</span>
    </div>
  );
}

function ScheduleSuggestionsPanel({ onAddToCalendar, onViewTask, suggestions = [] }) {
  if (suggestions.length === 0) return null;

  return (
    <section className="schedule-suggestions-panel" aria-label="今日安排建议">
      <div className="schedule-suggestions-heading">
        <div>
          <p className="eyebrow">Schedule Assist</p>
          <h3>今日安排建议</h3>
        </div>
        <CalendarClock size={20} />
      </div>
      <div className="schedule-suggestion-list">
        {suggestions.map((suggestion) => (
          <article className={`schedule-suggestion-card is-${suggestion.level}`} key={suggestion.id}>
            <div className="schedule-suggestion-card-heading">
              <div>
                <strong>{suggestion.title}</strong>
                <p>{suggestion.reason}</p>
              </div>
              <span>{suggestion.type === "habit" ? "习惯" : suggestion.level === "high" ? "优先" : "建议"}</span>
            </div>
            <p className="schedule-suggestion-action">{suggestion.action}</p>
            {suggestion.tasks.length > 0 ? (
              <div className="schedule-suggestion-tasks">
                {suggestion.tasks.map((task) => (
                  <div className="schedule-suggestion-task" key={task.id}>
                    <div>
                      <strong>{task.title}</strong>
                      <span>
                        {getPriorityMeta(task.priority).label}
                        {task.dueAt ? ` · 截止 ${formatDateTime(task.dueAt)}` : ""}
                        {task.followUpAt ? ` · 跟进 ${formatDateTime(task.followUpAt)}` : ""}
                      </span>
                    </div>
                    <div className="schedule-suggestion-task-actions">
                      <button className="icon-button" type="button" onClick={() => onViewTask(task.id)} title="查看任务">
                        <Eye size={16} />
                      </button>
                      {task.dueAt ? (
                        <button className="icon-button" type="button" onClick={() => onAddToCalendar(task)} title="导出日历">
                          <CalendarClock size={16} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function MobileHomePanel({
  captureStatus,
  isVoiceListening,
  now,
  onAddToCalendar,
  onCompleteTask,
  onOpenFullBoard,
  onQuickTextChange,
  onStartTask,
  onStartVoice,
  onSubmitQuickTask,
  onViewTask,
  quickText,
  tasks,
}) {
  const overdueCount = tasks.filter((task) => isOverdue(task, now)).length;

  return (
    <section className="mobile-home" aria-label="手机工作台">
      <div className="mobile-home-heading">
        <div>
          <p className="eyebrow">Mobile</p>
          <h2>今日待办</h2>
        </div>
        <button className="secondary-button" type="button" onClick={onOpenFullBoard}>
          <ListChecks size={17} />
          看板
        </button>
      </div>

      <div className="mobile-stat-strip" aria-label="今日概览">
        <span aria-label={`今日重点 ${tasks.length} 项`}>
          <ListChecks size={15} />
          {tasks.length}
        </span>
        <span aria-label={`逾期 ${overdueCount} 项`}>
          <Bell size={15} />
          {overdueCount}
        </span>
      </div>

      <form className="mobile-capture" onSubmit={onSubmitQuickTask}>
        <label>
          速记
          <textarea
            value={quickText}
            onChange={(event) => onQuickTextChange(event.target.value)}
            rows={2}
            placeholder="例如：下午问王总合同"
          />
        </label>
        <div className="mobile-capture-actions">
          <button className="secondary-button" type="button" onClick={onStartVoice}>
            <MessageSquareText size={17} />
            {isVoiceListening ? "停止" : "语音"}
          </button>
          <button className="primary-button" type="submit">
            <Plus size={17} />
            创建
          </button>
        </div>
        {captureStatus ? <p className="mobile-capture-status">{captureStatus}</p> : null}
      </form>

      <div className="mobile-task-list">
        {tasks.length === 0 ? (
          <EmptyState icon={<CheckCircle2 size={23} />} text="今天没有需要盯住的任务" />
        ) : (
          tasks.map((task) => (
            <MobileTaskCard
              key={task.id}
              task={task}
              now={now}
              onAddToCalendar={onAddToCalendar}
              onCompleteTask={onCompleteTask}
              onStartTask={onStartTask}
              onViewTask={onViewTask}
            />
          ))
        )}
      </div>
    </section>
  );
}

function MobileTaskCard({ task, now, onAddToCalendar, onCompleteTask, onStartTask, onViewTask }) {
  const priority = getPriorityMeta(task.priority);
  const status = getStatusMeta(task.status);
  const dailyProgress = getDailyProgress(task, now);
  const reminderAt = getTaskReminderAt(task);
  const reminderWindowLabel = formatReminderWindow(task);

  return (
    <article className={`mobile-task-card priority-${task.priority}`}>
      <button className="mobile-task-summary" type="button" onClick={() => onViewTask(task)}>
        <span>{task.title}</span>
        <strong>{status.label}</strong>
      </button>
      <div className="mobile-task-meta">
        <span>{priority.label}</span>
        {dailyProgress.isScheduled ? <span>{formatTaskRepeat(task)}</span> : null}
        {task.dueAt ? (
          <span>
            <CalendarClock size={14} />
            {formatDateTime(task.dueAt)}
          </span>
        ) : null}
        {reminderWindowLabel ? (
          <span>
            <Bell size={14} />
            {reminderWindowLabel}
          </span>
        ) : reminderAt ? (
          <span>
            <Bell size={14} />
            {formatDateTime(reminderAt)}
          </span>
        ) : null}
        {task.owner ? <span>{task.owner}</span> : null}
      </div>
      {dailyProgress.isScheduled ? (
        <DailyProgressBadge progress={dailyProgress} />
      ) : null}
      <div className="mobile-task-actions">
        <button type="button" onClick={() => onStartTask(task)}>
          开始
        </button>
        <button
          type="button"
          onClick={() => onCompleteTask(task)}
          disabled={dailyProgress.isScheduled && dailyProgress.available === 0}
        >
          {dailyProgress.isScheduled ? "完成一次" : "完成"}
        </button>
        {task.dueAt ? (
          <button type="button" onClick={() => onAddToCalendar(task)}>
            日历
          </button>
        ) : null}
        <button type="button" onClick={() => onViewTask(task)}>
          详情
        </button>
      </div>
    </article>
  );
}

function ReportPanel({
  dailyReport,
  visibleLogs,
  logRange,
  onCancelDuplicateTasks,
  onLogRangeChange,
  onMarkStaleTask,
  onMergeSimilarTasks,
  onPreviewAttachment,
  onViewTask,
  organizingSuggestions,
}) {
  return (
    <div className="report-panel">
      <div className="section-toolbar report-toolbar">
        <div>
          <p className="eyebrow">Daily Report</p>
          <h2>工作日报</h2>
        </div>
        <FileText size={20} />
      </div>

      <div className="segmented-control compact report-range" aria-label="日志范围">
        {logRanges.map((range) => (
          <button
            key={range.value}
            className={logRange === range.value ? "is-active" : ""}
            type="button"
            onClick={() => onLogRangeChange(range.value)}
          >
            {range.label}
          </button>
        ))}
      </div>

      <div className="daily-report">
        <div className="report-card">
          <strong>日报概览</strong>
          <div className="report-metrics">
            <span>创建 {dailyReport.metrics.created}</span>
            <span>执行 {dailyReport.metrics.started}</span>
            <span>完成 {dailyReport.metrics.completed}</span>
            <span>未完成 {dailyReport.metrics.active}</span>
            <span>等待他人 {dailyReport.metrics.waiting}</span>
            <span>逾期 {dailyReport.metrics.overdue}</span>
            <span>错过时段 {dailyReport.metrics.missed}</span>
          </div>
        </div>

        <div className="report-grid">
          <article className="report-section">
            <strong>今日完成</strong>
            <ReportTaskList
              emptyText="今天还没有完成任务。"
              onPreviewAttachment={onPreviewAttachment}
              onViewTask={onViewTask}
              tasks={dailyReport.sections.completedTasks}
            />
          </article>

          <article className="report-section">
            <strong>未完成 / 逾期</strong>
            <ReportTaskList
              emptyText="今天没有逾期任务。"
              onPreviewAttachment={onPreviewAttachment}
              onViewTask={onViewTask}
              tasks={dailyReport.sections.overdueTasks}
            />
          </article>

          <article className="report-section">
            <strong>等待他人</strong>
            <ReportTaskList
              emptyText="今天没有等待他人的事项。"
              onPreviewAttachment={onPreviewAttachment}
              onViewTask={onViewTask}
              tasks={dailyReport.sections.waitingTasks}
            />
          </article>

          <article className="report-section">
            <strong>明日重点</strong>
            <ReportTaskList
              emptyText="暂无重点任务。"
              onPreviewAttachment={onPreviewAttachment}
              onViewTask={onViewTask}
              tasks={dailyReport.sections.tomorrowFocus}
            />
          </article>
        </div>
      </div>

      <OrganizingPanel
        onCancelDuplicateTasks={onCancelDuplicateTasks}
        onMarkStaleTask={onMarkStaleTask}
        onMergeSimilarTasks={onMergeSimilarTasks}
        onViewTask={onViewTask}
        suggestions={organizingSuggestions}
      />

      <h3 className="log-title">日志明细</h3>
      <div className="log-list">
        {visibleLogs.length === 0 ? (
          <EmptyState icon={<FileText size={22} />} text="还没有日志记录" />
        ) : (
          visibleLogs.map((log) => (
            <article className="log-item" key={log.id}>
              <strong>{log.action}</strong>
              <span>{formatDateTime(log.createdAt)}</span>
              <p>{log.taskTitle || log.detail}</p>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

function OrganizingPanel({
  onCancelDuplicateTasks,
  onMarkStaleTask,
  onMergeSimilarTasks,
  onViewTask,
  suggestions,
}) {
  const duplicateGroups = suggestions?.duplicateGroups || [];
  const similarGroups = suggestions?.similarGroups || [];
  const staleTasks = suggestions?.staleTasks || [];
  const suggestionCount = duplicateGroups.length + similarGroups.length + staleTasks.length;

  return (
    <section className="organizing-panel" aria-label="AI任务整理">
      <div className="organizing-heading">
        <div>
          <p className="eyebrow">AI Organize</p>
          <h3>AI任务整理</h3>
        </div>
        <span>{suggestionCount > 0 ? `${suggestionCount} 条建议` : "今日清爽"}</span>
      </div>

      {suggestionCount === 0 ? (
        <EmptyState icon={<Wand2 size={22} />} text="没有发现重复、相似或长期未完成任务" />
      ) : (
        <div className="organizing-list">
          {duplicateGroups.map((group) => (
            <OrganizingGroupCard
              actionLabel="取消重复项"
              key={group.id}
              kind="重复任务"
              onApply={() => onCancelDuplicateTasks(group)}
              onViewTask={onViewTask}
              reason={group.reason}
              tasks={group.tasks}
            />
          ))}

          {similarGroups.map((group) => (
            <OrganizingGroupCard
              actionLabel="合并到主任务"
              key={group.id}
              kind="相似任务"
              onApply={() => onMergeSimilarTasks(group)}
              onViewTask={onViewTask}
              reason={group.reason}
              tasks={group.tasks}
            />
          ))}

          {staleTasks.map((item) => (
            <OrganizingStaleCard
              item={item}
              key={item.task.id}
              onApply={() => onMarkStaleTask(item.task)}
              onViewTask={onViewTask}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function OrganizingTaskButton({ onViewTask, task }) {
  const status = getStatusMeta(task.status);
  const priority = getPriorityMeta(task.priority);

  return (
    <button className="organizing-task" type="button" onClick={() => onViewTask(task)} title={`查看详情：${task.title}`}>
      <span>{task.title}</span>
      <em>
        {status.label} · {priority.label}
      </em>
    </button>
  );
}

function OrganizingGroupCard({ actionLabel, kind, onApply, onViewTask, reason, tasks }) {
  return (
    <article className="organizing-card">
      <div className="organizing-card-heading">
        <strong>{kind}</strong>
        <span>{tasks.length} 条</span>
      </div>
      <p>{reason}</p>
      <div className="organizing-task-list">
        {tasks.map((task) => (
          <OrganizingTaskButton key={task.id} onViewTask={onViewTask} task={task} />
        ))}
      </div>
      <button className="secondary-button" type="button" onClick={onApply}>
        <Wand2 size={16} />
        {actionLabel}
      </button>
    </article>
  );
}

function OrganizingStaleCard({ item, onApply, onViewTask }) {
  return (
    <article className="organizing-card stale">
      <div className="organizing-card-heading">
        <strong>长期未完成</strong>
        <span>{item.days} 天</span>
      </div>
      <p>{item.reason}</p>
      <OrganizingTaskButton onViewTask={onViewTask} task={item.task} />
      <button className="secondary-button" type="button" onClick={onApply}>
        <Wand2 size={16} />
        标记长期未完成
      </button>
    </article>
  );
}

function ReportTaskList({ emptyText, onPreviewAttachment, onViewTask, tasks }) {
  if (tasks.length === 0) {
    return <p>{emptyText}</p>;
  }

  return (
    <div className="report-task-list">
      {tasks.map((task) => (
        <ReportTaskItem
          key={task.id}
          task={task}
          onPreviewAttachment={onPreviewAttachment}
          onViewTask={onViewTask}
        />
      ))}
    </div>
  );
}

function ReportTaskItem({ task, onPreviewAttachment, onViewTask }) {
  const attachments = normalizeAttachments(task.attachments);
  const priority = getPriorityMeta(task.priority);
  const status = getStatusMeta(task.status);
  const reminderWindowLabel = formatReminderWindow(task);

  return (
    <article className="report-task-item">
      <button
        className="report-task-summary"
        type="button"
        onClick={() => onViewTask(task)}
        title={`查看详情：${task.title}`}
      >
        <span className="report-task-title">{task.title}</span>
        <span className="report-task-action">
          <Eye size={14} />
          详情
        </span>
        <span className="report-task-meta">
          <em>{status.label}</em>
          <em>{priority.label}</em>
          {task.dueAt ? <em>{formatDateTime(task.dueAt)}</em> : null}
          {reminderWindowLabel ? <em>{reminderWindowLabel}</em> : null}
          {attachments.length > 0 ? <em>附件 {attachments.length}</em> : null}
        </span>
      </button>

      {attachments.length > 0 ? (
        <div className="report-task-attachments" aria-label={`${task.title} 的附件`}>
          {attachments.map((attachment) => (
            <button
              type="button"
              key={attachment.id}
              onClick={() => onPreviewAttachment(attachment)}
              title={`预览附件：${attachment.name}`}
            >
              {attachment.type === "image" && attachment.path.startsWith("data:image/") ? (
                <img className="task-attachment-thumb" src={attachment.path} alt="" />
              ) : (
                <Paperclip size={14} />
              )}
              <span>{attachment.name}</span>
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function TaskDetailDialog({ task, now, onAddToCalendar, onClose, onCopy, onEdit, onGenerateFollowUpDraft, onConfirmFollowUp, onPreviewAttachment }) {
  const [followUpDraft, setFollowUpDraft] = useState(task.followUpDraft || "");

  useEffect(() => {
    setFollowUpDraft(task.followUpDraft || "");
  }, [task.id, task.followUpDraft]);

  const attachments = normalizeAttachments(task.attachments);
  const priority = getPriorityMeta(task.priority);
  const status = getStatusMeta(task.status);
  const dailyProgress = getDailyProgress(task, now);
  const tags = Array.isArray(task.tags) ? task.tags : [];
  const reminderAt = getTaskReminderAt(task);
  const reminderWindowLabel = formatReminderWindow(task);
  const followUpDue = isFollowUpDue(task, now);
  const launchActionValue = normalizeLaunchAction(task.launchAction);
  const launchActionMeta = launchActionTypes.find((item) => item.value === launchActionValue.type);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="task-detail-dialog"
        role="dialog"
        aria-label={`任务详情：${task.title}`}
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="task-detail-heading">
          <div>
            <p className="eyebrow">Task Detail</p>
            <h2>{task.title}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} title="关闭详情">
            <X size={18} />
          </button>
        </div>

        <div className="task-detail-meta">
          <span>{status.label}</span>
          <span>{priority.label}</span>
          {dailyProgress.isScheduled ? <span>重复：{formatTaskRepeat(task)}</span> : null}
          {task.dueAt ? (
            <span>
              <CalendarClock size={14} />
              {formatDateTime(task.dueAt)}
            </span>
          ) : (
            <span>未设置截止时间</span>
          )}
          {reminderWindowLabel ? (
            <span>
              <Bell size={14} />
              预定提醒 · {reminderWindowLabel}
            </span>
          ) : reminderAt ? (
            <span>
              <Bell size={14} />
              提前{getReminderIntervalMinutes(task)}分钟提醒 · 从 {formatDateTime(reminderAt)} 开始
            </span>
          ) : null}
          {task.owner ? <span>负责人：{task.owner}</span> : null}
          {task.source ? <span>来源：{task.source}</span> : null}
          {launchActionValue.target ? (
            <span title={launchActionValue.target}>
              {launchActionMeta?.label || "执行动作"}：{launchActionValue.target}
            </span>
          ) : null}
        </div>

        {task.status === "waiting" ? (
          <section className={`task-follow-up-card ${followUpDue ? "is-due" : ""}`}>
            <div className="task-follow-up-heading">
              <div>
                <strong>主动跟进</strong>
                <span>
                  {task.waitingFor ? `等待：${task.waitingFor}` : "尚未填写等待对象"}
                  {task.followUpAt ? ` · 下次跟进：${formatDateTime(task.followUpAt)}` : " · 未设置跟进时间"}
                </span>
              </div>
              {followUpDue ? <em>该跟进了</em> : null}
            </div>
            <textarea
              value={followUpDraft}
              onChange={(event) => setFollowUpDraft(event.target.value)}
              rows={4}
              placeholder="生成一段可复制、可编辑的催办消息"
            />
            <div className="task-detail-follow-up-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setFollowUpDraft(onGenerateFollowUpDraft(task))}
              >
                <MessageSquareText size={17} />
                生成草稿
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => onConfirmFollowUp(task, followUpDraft)}
                disabled={!followUpDraft.trim() && !task.title.trim()}
              >
                <CheckCircle2 size={17} />
                已跟进并记录
              </button>
            </div>
            <p>仅记录跟进和保存草稿，不会自动发送消息。</p>
          </section>
        ) : null}

        {dailyProgress.isScheduled ? (
          <>
            <DailyProgressBadge progress={dailyProgress} />
            <div className="slot-state-list">
              {dailyProgress.slotStates.map((slot) => (
                <span
                  className={[
                    "slot-state",
                    slot.isDone ? "is-done" : "",
                    slot.isMissed ? "is-missed" : "",
                    slot.isAvailable ? "is-available" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  key={slot.value}
                >
                  {slot.label}
                </span>
              ))}
            </div>
          </>
        ) : null}

        <div className="task-detail-grid">
          <section className="task-detail-card">
            <strong>任务说明</strong>
            {task.note ? <p>{task.note}</p> : <p className="task-detail-empty">暂无备注。</p>}
            {tags.length > 0 ? (
              <div className="tag-list task-detail-tags">
                {tags.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="task-detail-card">
            <strong>附件</strong>
            {attachments.length === 0 ? (
              <p className="task-detail-empty">暂无附件。</p>
            ) : (
              <div className="task-detail-attachment-list">
                {attachments.map((attachment) => (
                  <button
                    className="task-detail-attachment"
                    type="button"
                    key={attachment.id}
                    onClick={() => onPreviewAttachment(attachment)}
                    title={`预览附件：${attachment.name}`}
                  >
                    {attachment.type === "image" && attachment.path.startsWith("data:image/") ? (
                      <img className="task-detail-thumb" src={attachment.path} alt="" />
                    ) : (
                      <Paperclip size={18} />
                    )}
                    <span>
                      <strong>{attachment.name}</strong>
                      <em>{attachment.type === "image" ? "图片附件" : "文件附件"}</em>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="task-detail-actions">
          {task.dueAt ? (
            <button className="secondary-button" type="button" onClick={() => onAddToCalendar(task)}>
              <CalendarClock size={18} />
              添加到日历
            </button>
          ) : null}
          <button className="secondary-button" type="button" onClick={() => onCopy(task)}>
            <Copy size={18} />
            复制任务
          </button>
          <button className="secondary-button" type="button" onClick={() => onEdit(task)}>
            <FileText size={18} />
            编辑任务
          </button>
          <button className="primary-button" type="button" onClick={onClose}>
            关闭
          </button>
        </div>
      </section>
    </div>
  );
}

function AttachmentPreviewDialog({ preview, onClose, onOpen }) {
  const { attachment, imageUrl, message, status } = preview;
  const hasImagePreview = status === "ready" && imageUrl;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="attachment-preview-dialog"
        role="dialog"
        aria-label={`附件预览：${attachment.name}`}
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="attachment-preview-heading">
          <div>
            <p className="eyebrow">Preview</p>
            <h2>{attachment.name}</h2>
            <span>{attachment.type === "image" ? "图片附件" : "文件附件"}</span>
          </div>
          <button className="icon-button" type="button" onClick={onClose} title="关闭预览">
            <X size={18} />
          </button>
        </div>

        <div className="attachment-preview-stage">
          {status === "loading" ? (
            <EmptyState icon={<ImageIcon size={26} />} text="正在加载预览" />
          ) : hasImagePreview ? (
            <img className="attachment-preview-image" src={imageUrl} alt={attachment.name} />
          ) : (
            <div className="attachment-preview-empty">
              <ImageIcon size={28} />
              <strong>暂无可用预览</strong>
              <p>{message || "这个附件暂时无法在应用内预览。"}</p>
            </div>
          )}
        </div>

        <div className="attachment-preview-actions">
          <button className="secondary-button" type="button" onClick={() => onOpen(attachment)}>
            <Paperclip size={18} />
            打开附件
          </button>
          <button className="primary-button" type="button" onClick={onClose}>
            关闭
          </button>
        </div>
      </section>
    </div>
  );
}

function TaskRow({
  task,
  now,
  onCopy,
  onEdit,
  onStatusChange,
  onStart,
  onCompleteOnce,
  onPreviewAttachment,
  onDelete,
}) {
  const priority = getPriorityMeta(task.priority);
  const status = getStatusMeta(task.status);
  const statusTone = taskStatuses.some((item) => item.value === task.status) ? task.status : "todo";
  const overdue = isOverdue(task, now);
  const isDeferred = task.status === "deferred";
  const dailyProgress = getDailyProgress(task, now);
  const isScheduledTask = dailyProgress.isScheduled;
  const reminderAt = getTaskReminderAt(task);
  const reminderWindowLabel = formatReminderWindow(task);
  const taskAttachments = normalizeAttachments(task.attachments);
  const openEditor = () => onEdit(task);
  const stopRowClick = (event) => event.stopPropagation();
  const handleRowKeyDown = (event) => {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openEditor();
    }
  };

  return (
    <article
      className={`task-row priority-${task.priority} status-${statusTone} ${overdue ? "is-overdue" : ""}`}
      onClick={openEditor}
      onKeyDown={handleRowKeyDown}
      role="button"
      tabIndex={0}
      aria-label={`编辑任务：${task.title}`}
    >
      <div className="task-main">
        <div className="task-title-line">
          <span className="priority-dot" aria-hidden="true" />
          <h3>{task.title}</h3>
        </div>
        <div className="task-meta">
          <span className={`task-status-pill status-${statusTone}`}>{status.label}</span>
          <span>{priority.label}</span>
          {isScheduledTask ? <span>{formatTaskRepeat(task)}</span> : null}
          <span>
            <CalendarClock size={14} />
            {formatDateTime(task.dueAt)}
          </span>
          {isDeferred ? <span>提醒已暂停</span> : reminderWindowLabel ? (
            <span>
              <Bell size={14} />
              预定提醒 · {reminderWindowLabel}
            </span>
          ) : reminderAt ? (
            <span>
              <Bell size={14} />
              提前{getReminderIntervalMinutes(task)}分钟提醒 · 从 {formatDateTime(reminderAt)} 开始
            </span>
          ) : null}
          {task.owner ? <span>{task.owner}</span> : null}
          {task.status === "waiting" && task.waitingFor ? <span>等待：{task.waitingFor}</span> : null}
          {task.status === "waiting" && task.followUpAt ? (
            <span className={isFollowUpDue(task, now) ? "is-follow-up-due" : ""}>
              <MessageSquareText size={14} />
              跟进：{formatDateTime(task.followUpAt)}
            </span>
          ) : null}
        </div>
        {isScheduledTask && !isDeferred ? (
          <>
            <DailyProgressBadge progress={dailyProgress} />
            <div className="slot-state-list">
              {dailyProgress.slotStates.map((slot) => (
                <span
                  className={[
                    "slot-state",
                    slot.isDone ? "is-done" : "",
                    slot.isMissed ? "is-missed" : "",
                    slot.isAvailable ? "is-available" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  key={slot.value}
                >
                  {slot.label}
                </span>
              ))}
            </div>
          </>
        ) : null}
        {task.note ? <p className="task-note">{task.note}</p> : null}
        {taskAttachments.length > 0 ? (
          <div className="task-attachments" onClick={stopRowClick}>
            {taskAttachments.map((attachment) => (
              <button
                type="button"
                key={attachment.id}
                onClick={() => onPreviewAttachment(attachment)}
                title="预览附件"
              >
                {attachment.type === "image" && attachment.path.startsWith("data:image/") ? (
                  <img className="task-attachment-thumb" src={attachment.path} alt="" />
                ) : (
                  <Eye size={14} />
                )}
                <span>{attachment.name}</span>
              </button>
            ))}
          </div>
        ) : null}
        {task.tags.length > 0 ? (
          <div className="tag-list">
            {task.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="task-actions" onClick={stopRowClick}>
        <select value={task.status} onChange={(event) => onStatusChange(task, event.target.value)}>
          {taskStatuses.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        {isDeferred ? (
          <button type="button" onClick={() => onStatusChange(task, "todo")}>
            恢复待办
          </button>
        ) : (
          <button type="button" onClick={() => onStart(task)}>
            {task.status === "done" ? "重新开始" : "开始执行"}
          </button>
        )}
        {!isDeferred && isScheduledTask ? (
          <button type="button" onClick={() => onCompleteOnce(task)} disabled={dailyProgress.available === 0}>
            完成一次
          </button>
        ) : isDeferred ? null : (
          <button type="button" onClick={() => onStatusChange(task, "done")} disabled={task.status === "done"}>
            完成任务
          </button>
        )}
        <button className="icon-button" type="button" onClick={() => onCopy(task)} title="复制任务">
          <Copy size={17} />
        </button>
        <button className="icon-button danger" type="button" onClick={() => onDelete(task)} title="删除任务">
          <Trash2 size={17} />
        </button>
      </div>
    </article>
  );
}

export default App;
