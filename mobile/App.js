import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  createId,
  createLog,
  createTask,
  formatDateTime,
  getDailyProgress,
  getPriorityMeta,
  getStatusMeta,
  getTaskReminderWindow,
  isActiveTask,
  isOverdue,
  normalizeSyncData,
  normalizeDailySlots,
  normalizeTags,
  reactivateRecurringTask,
  priorities,
  taskStatuses,
  dailySlots,
  workDomains,
} from "./src/lib/shared.js";
import { createTombstone } from "../src/lib/syncModel.js";
import { addTaskToCalendar, ensureWritableCalendar, removeTaskFromCalendar, requestCalendarPermission } from "./src/lib/calendar.js";
import { clearStoredAuth } from "./src/lib/authStorage.js";
import {
  getStoredAuth,
  getSyncConflictPolicy,
  loadCurrentData,
  login,
  register,
  saveCurrentData,
  setSyncConflictPolicy,
} from "./src/lib/api.js";
import { configureNotificationChannel, requestNotificationPermission, schedulePunchNotifications, scheduleTaskNotifications } from "./src/lib/notifications.js";
import { loadPunchSettings } from "./src/lib/punchStorage.js";
import { encryptVaultPayload, decryptVaultPayload } from "../src/lib/vaultCrypto.js";
import { colors, styles } from "./src/mobileStyles.js";
import {
  AssistantScreen,
  ConnectionsScreen,
  MemoryScreen,
  MoreScreen,
  NotebookScreen,
  ProfileScreen,
  RemindersScreen,
  ReportScreen,
  ToolsScreen,
  VaultScreen,
} from "./src/components/FeatureScreens.js";

const emptyData = normalizeSyncData({});
const moduleTitles = {
  assistant: "AI工作台", memory: "长期记忆", vault: "安全速记", report: "工作日报",
  notebook: "笔记本", tools: "工具库", connections: "外部连接", reminders: "每日提醒", profile: "个人信息",
};

const taskFilterIcons = {
  active: "◔",
  all: "▦",
  todo: "○",
  doing: "▶",
  waiting: "◷",
  pending_acceptance: "✓",
  deferred: "Ⅱ",
  overdue: "!",
  done: "✓",
};

function formatDate(value) {
  if (!value) return "未设置时间";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatDateTime(date.toISOString()) : "未设置时间";
}

function parseDateInput(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function getTaskSortTime(task) {
  const date = new Date(task.dueAt || task.reminderEndAt || task.updatedAt || 0).getTime();
  return Number.isFinite(date) ? date : Number.MAX_SAFE_INTEGER;
}

function getTaskDraft(task) {
  if (!task) return {};
  return { ...task, tags: Array.isArray(task.tags) ? task.tags.join(", ") : task.tags || "", dailySlotValues: task.dailySlots || [] };
}

function prepareRecurringTasks(data, now = new Date()) {
  const reactivatedTasks = data.tasks.map((task) => reactivateRecurringTask(task, now));
  const changedTasks = reactivatedTasks.filter((task, index) => task !== data.tasks[index]);

  if (changedTasks.length === 0) {
    return { data, changed: false };
  }

  return {
    changed: true,
    data: {
      ...data,
      tasks: reactivatedTasks,
      logs: [
        ...data.logs,
        ...changedTasks.map((task) => createLog("恢复周期任务", task, "到达新的周期日期，已自动恢复为待办", now)),
      ],
    },
  };
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}

function AppContent() {
  const [auth, setAuth] = useState(null);
  const [data, setData] = useState(emptyData);
  const [revision, setRevision] = useState(null);
  const [syncConflictPolicy, setSyncConflictPolicyState] = useState("merge");
  const [screen, setScreen] = useState("home");
  const [editorTask, setEditorTask] = useState(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [revealedVault, setRevealedVault] = useState({});
  const [unlockItem, setUnlockItem] = useState(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([getStoredAuth(), configureNotificationChannel(), getSyncConflictPolicy()])
      .then(async ([storedAuth, _notificationResult, storedPolicy]) => {
        if (!mounted) return;
        setAuth(storedAuth);
        setSyncConflictPolicyState(storedPolicy);
        if (storedAuth) await refreshData(storedPolicy);
      })
      .catch((error) => mounted && setMessage(error.message))
      .finally(() => mounted && setBooting(false));
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    async function reschedulePunchNotifications() {
      try {
        const settings = await loadPunchSettings();
        if (mounted && settings.enabled) await schedulePunchNotifications(settings);
      } catch {
        // The reminders screen reports configuration errors to the user.
      }
    }
    reschedulePunchNotifications();
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      reschedulePunchNotifications();
      if (auth) refreshData().catch((error) => setMessage(error.message));
    });
    return () => { mounted = false; subscription.remove(); };
  }, [auth]);

  async function refreshData(policy = syncConflictPolicy) {
    const envelope = await loadCurrentData();
    const prepared = prepareRecurringTasks(envelope.data);
    const nextEnvelope = prepared.changed
      ? await saveCurrentData(prepared.data, envelope.revision, { conflictPolicy: policy })
      : envelope;

    setData(nextEnvelope.data);
    setRevision(nextEnvelope.revision);
    await Promise.all((nextEnvelope.data.tasks || []).filter(isActiveTask).map((task) => scheduleTaskNotifications(task).catch(() => [])));
    const calendarResult = await syncAutoCalendarForTasks(nextEnvelope.data.tasks, nextEnvelope.data.settings.calendarAutoWriteEnabled);
    if (calendarResult.permissionDenied) setMessage("自动写入系统日历未生效，请先开启日历权限");
  }

  async function handleAuth(mode, credentials) {
    setBusy(true); setMessage("");
    try {
      const nextAuth = mode === "register" ? await register(credentials.username, credentials.password, credentials.displayName) : await login(credentials.username, credentials.password);
      setAuth(nextAuth); await refreshData();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }

  async function persistData(nextData) {
    if (revision === null) throw new Error("请先同步账号数据");
    setBusy(true); setMessage("");
    try {
      const envelope = await saveCurrentData(normalizeSyncData(nextData), revision, { conflictPolicy: syncConflictPolicy });
      setData(envelope.data); setRevision(envelope.revision);
      if (envelope.resolution === "cloud-wins") {
        setMessage("检测到云端更新，已保留云端版本");
      } else if (envelope.resolution === "local-wins") {
        setMessage("检测到云端更新，已按本地覆盖云端重试同步");
      } else if (envelope.resolution === "merge") {
        setMessage("检测到云端更新，已合并后重试同步");
      }
      await Promise.all((envelope.data.tasks || []).filter(isActiveTask).map((task) => scheduleTaskNotifications(task).catch(() => [])));
      return envelope.data;
    } catch (error) { setMessage(error.message); throw error; } finally { setBusy(false); }
  }

  async function syncAutoCalendarForTasks(tasks, enabled) {
    if (!enabled) return { permissionDenied: false, failed: 0 };

    const activeTasks = (tasks || []).filter((task) => isActiveTask(task) && (task.dueAt || task.reminderStartAt));
    if (activeTasks.length) {
      const permission = await requestCalendarPermission();
      if (!permission.granted) return { permissionDenied: true, failed: 0 };
      try {
        await ensureWritableCalendar();
      } catch {
        return { permissionDenied: false, failed: activeTasks.length };
      }
    }

    let failed = 0;
    for (const task of tasks || []) {
      try {
        if (isActiveTask(task) && (task.dueAt || task.reminderStartAt)) {
          await addTaskToCalendar(task);
        } else {
          await removeTaskFromCalendar(task.id);
        }
      } catch {
        failed += 1;
      }
    }
    return { permissionDenied: false, failed };
  }

  async function syncTaskCalendar(task, enabled) {
    if (!enabled) return;
    try {
      if (isActiveTask(task) && (task.dueAt || task.reminderStartAt)) {
        await addTaskToCalendar(task);
      } else {
        await removeTaskFromCalendar(task.id);
      }
    } catch (error) {
      setMessage(`任务已保存，但日历同步失败：${error.message}`);
    }
  }

  async function saveTask(draft) {
    const now = new Date();
    const dailySlotsForTask = normalizeDailySlots(draft.dailySlotValues, 0);
    const { dailySlotValues, ...taskDraft } = draft;
    const task = draft.id
      ? { ...taskDraft, tags: normalizeTags(draft.tags), dailySlots: dailySlotsForTask, dailyTarget: dailySlotsForTask.length, updatedAt: now.toISOString() }
      : createTask({ ...draft, source: draft.source || "手机速记" }, now);
    const nextData = await persistData({ ...data, tasks: draft.id ? data.tasks.map((item) => item.id === task.id ? task : item) : [task, ...data.tasks], logs: [...data.logs, createLog(draft.id ? "修改任务" : "创建任务", task, "移动端操作")] });
    await syncTaskCalendar(task, nextData.settings.calendarAutoWriteEnabled);
    setEditorTask(null); setScreen("home");
  }

  async function updateTask(task, patch, action = "修改任务") {
    const nextTask = { ...task, ...patch, updatedAt: new Date().toISOString() };
    const nextData = await persistData({ ...data, tasks: data.tasks.map((item) => item.id === task.id ? nextTask : item), logs: [...data.logs, createLog(action, nextTask, "移动端操作")] });
    await syncTaskCalendar(nextTask, nextData.settings.calendarAutoWriteEnabled);
  }

  async function deleteTask(task) {
    Alert.alert("删除任务", `确定删除“${task.title}”吗？`, [
      { text: "取消", style: "cancel" },
      { text: "删除", style: "destructive", onPress: async () => { try { const nextData = await persistData({ ...data, tasks: data.tasks.filter((item) => item.id !== task.id), tombstones: [...data.tombstones, createTombstone("tasks", task.id, "mobile")], logs: [...data.logs, createLog("删除任务", task, "移动端删除")] }); if (nextData.settings.calendarAutoWriteEnabled) await removeTaskFromCalendar(task.id); } catch (error) { Alert.alert("删除失败", error.message); } } },
    ]);
  }

  async function saveVault(draft, existingItem) {
    const secret = String(draft.password || "");
    if (!secret && !existingItem) throw new Error("请填写密码或 Token");
    const encrypted = secret ? await encryptVaultPayload({ url: draft.url, note: draft.note, accounts: [{ username: draft.username, password: secret, note: "" }] }, secret) : existingItem.encrypted;
    const now = new Date().toISOString();
    const item = { ...(existingItem || {}), id: existingItem?.id || createId("vault"), title: draft.title.trim(), category: draft.category, tags: draft.tags, usernameHint: draft.username ? `${draft.username.slice(0, 2)}••` : "", encrypted, createdAt: existingItem?.createdAt || now, updatedAt: now };
    await persistData({ ...data, vaultItems: existingItem ? data.vaultItems.map((entry) => entry.id === item.id ? item : entry) : [item, ...data.vaultItems], logs: [...data.logs, createLog(existingItem ? "修改安全速记" : "创建安全速记", item, "移动端操作")] });
  }

  async function revealVault(item, password) {
    try { const plaintext = await decryptVaultPayload(item.encrypted, password); setRevealedVault((current) => ({ ...current, [item.id]: plaintext })); setUnlockItem(null); }
    catch { Alert.alert("解锁失败", "主密码不正确，或这条安全速记已损坏。"); }
  }

  async function logout() { await clearStoredAuth(); setAuth(null); setData(emptyData); setRevision(null); }

  async function handleConflictPolicyChange(nextPolicy) {
    const normalizedPolicy = await setSyncConflictPolicy(nextPolicy);
    setSyncConflictPolicyState(normalizedPolicy);
    try {
      await refreshData();
      setMessage("冲突处理策略已更新，正在同步最新数据");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleCalendarAutoWriteChange(enabled) {
    if (enabled) {
      try {
        const permission = await requestCalendarPermission();
        if (!permission.granted) {
          Alert.alert("日历权限", "请允许 Sherlly 写入手机日历后再开启自动写入。");
          return;
        }
        await ensureWritableCalendar();
      } catch (error) {
        Alert.alert("系统日历", error.message);
        return;
      }
    }

    try {
      const nextData = await persistData({ ...data, settings: { ...data.settings, calendarAutoWriteEnabled: enabled } });
      if (enabled) {
        const result = await syncAutoCalendarForTasks(nextData.tasks, true);
        setMessage(result.failed ? "自动写入已开启，但部分任务写入日历失败" : "自动写入系统日历已开启");
      } else {
        setMessage("自动写入系统日历已关闭，已有日历事件不会被删除");
      }
    } catch (error) {
      setMessage(error.message);
    }
  }

  if (booting) return <LoadingView />;
  if (!auth) return <AuthScreen busy={busy} message={message} onSubmit={handleAuth} />;
  const title = screen === "home" ? "今日工作台" : screen === "tasks" ? "任务看板" : moduleTitles[screen] || "更多功能";
  return <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.bg} />
    <View style={styles.appHeader}><View><Text style={styles.brand}>Sherlly</Text><Text style={styles.subtitle}>{auth.user?.displayName || auth.user?.username || "工作事项助理"}</Text></View><View style={styles.headerRight}>{busy ? <ActivityIndicator color={colors.accent} /> : null}<Text style={styles.headerTitle}>{title}</Text></View></View>
    {message ? <Notice text={message} /> : null}
    <View style={styles.content}>
      {screen === "home" ? <HomeScreen tasks={data.tasks} onAdd={() => setEditorTask({})} onEdit={setEditorTask} onComplete={(task) => updateTask(task, { status: "done", completedAt: new Date().toISOString() }, "完成任务")} onCalendar={addCalendar} /> : null}
      {screen === "tasks" ? <TaskBoardScreen tasks={data.tasks} onAdd={() => setEditorTask({})} onEdit={setEditorTask} onUpdate={updateTask} onDelete={deleteTask} onCalendar={addCalendar} /> : null}
      {screen === "more" ? <MoreScreen onOpen={setScreen} /> : null}
      {screen === "assistant" ? <AssistantScreen data={data} /> : null}
      {screen === "memory" ? <MemoryScreen tasks={data.tasks} onUpdate={updateTask} /> : null}
      {screen === "report" ? <ReportScreen tasks={data.tasks} logs={data.logs} /> : null}
      {screen === "vault" ? <VaultScreen items={data.vaultItems} revealed={revealedVault} onUnlock={setUnlockItem} onSave={saveVault} onDelete={(item) => persistData({ ...data, vaultItems: data.vaultItems.filter((entry) => entry.id !== item.id), tombstones: [...data.tombstones, createTombstone("vaultItems", item.id, "mobile")] })} /> : null}
      {screen === "notebook" ? <NotebookScreen notes={data.notes} onSave={async (note, existing) => { const now = new Date().toISOString(); const next = { ...existing, id: existing?.id || createId("note"), title: note.title.trim() || "未命名笔记", content: note.content, createdAt: existing?.createdAt || now, updatedAt: now }; await persistData({ ...data, notes: existing ? data.notes.map((item) => item.id === next.id ? next : item) : [next, ...data.notes] }); }} onDelete={(note) => persistData({ ...data, notes: data.notes.filter((item) => item.id !== note.id), tombstones: [...data.tombstones, createTombstone("notes", note.id, "mobile")] })} /> : null}
      {screen === "tools" ? <ToolsScreen tools={data.tools} onSave={async (tool, existing) => { const now = new Date().toISOString(); const next = { ...existing, id: existing?.id || createId("tool"), name: tool.name.trim(), path: tool.path.trim(), description: tool.description.trim(), category: tool.category, createdAt: existing?.createdAt || now, updatedAt: now }; await persistData({ ...data, tools: existing ? data.tools.map((item) => item.id === next.id ? next : item) : [next, ...data.tools] }); }} onDelete={(tool) => persistData({ ...data, tools: data.tools.filter((item) => item.id !== tool.id), tombstones: [...data.tombstones, createTombstone("tools", tool.id, "mobile")] })} /> : null}
      {screen === "connections" ? <ConnectionsScreen settings={data.settings} onChange={(settings) => persistData({ ...data, settings })} /> : null}
      {screen === "reminders" ? <RemindersScreen reminders={data.reminders} onSave={async (draft, existing) => { const now = new Date().toISOString(); const next = { ...existing, id: existing?.id || createId("reminder"), title: draft.title.trim(), time: draft.time, days: draft.days, enabled: draft.enabled !== false, repeatEnabled: draft.repeatEnabled !== false, createdAt: existing?.createdAt || now, updatedAt: now }; await persistData({ ...data, reminders: existing ? data.reminders.map((item) => item.id === next.id ? next : item) : [next, ...data.reminders] }); }} onDelete={(reminder) => persistData({ ...data, reminders: data.reminders.filter((item) => item.id !== reminder.id), tombstones: [...data.tombstones, createTombstone("reminders", reminder.id, "mobile")] })} /> : null}
      {screen === "profile" ? <ProfileScreen auth={auth} revision={revision} conflictPolicy={syncConflictPolicy} calendarAutoWriteEnabled={data.settings.calendarAutoWriteEnabled} onConflictPolicyChange={handleConflictPolicyChange} onCalendarAutoWriteChange={handleCalendarAutoWriteChange} onRefresh={async () => { try { await refreshData(); setMessage("同步完成"); } catch (error) { setMessage(error.message); } }} onNotifications={async () => { const permission = await requestNotificationPermission(); Alert.alert("通知权限", permission.granted ? "已允许任务提醒" : "通知权限未开启"); }} onCalendar={async () => { try { const permission = await requestCalendarPermission(); if (!permission.granted) throw new Error("日历权限未开启"); const calendar = await ensureWritableCalendar(); Alert.alert("系统日历", `已准备好可写入日历：${calendar.title || "Sherlly"}`); } catch (error) { Alert.alert("系统日历", error.message); } }} onLogout={logout} /> : null}
    </View>
    <View style={styles.tabBar}><TabButton icon="⌂" label="首页" active={screen === "home"} onPress={() => setScreen("home")} /><TabButton icon="☑" label="任务" active={screen === "tasks"} onPress={() => setScreen("tasks")} /><Pressable style={styles.addButton} onPress={() => setEditorTask({})} accessibilityLabel="新增任务"><Text style={styles.addButtonIcon}>＋</Text></Pressable><TabButton icon="•••" label="更多" active={screen === "more"} onPress={() => setScreen("more")} /><TabButton icon="⚙" label="设置" active={screen === "profile"} onPress={() => setScreen("profile")} /></View>
    {editorTask ? <TaskEditor task={editorTask.id ? getTaskDraft(editorTask) : null} onClose={() => setEditorTask(null)} onSave={saveTask} /> : null}
    {unlockItem ? <UnlockModal item={unlockItem} onClose={() => setUnlockItem(null)} onSubmit={(password) => revealVault(unlockItem, password)} /> : null}
  </SafeAreaView>;

  async function addCalendar(task) {
    try {
      await addTaskToCalendar(task);
      let notificationIds = [];
      let reminderMessage = "日历已写入，但该任务没有可安排的提醒时间或通知权限未开启。";
      try {
        notificationIds = await scheduleTaskNotifications(task);
        if (notificationIds.length) reminderMessage = "系统提醒也已安排。";
      } catch {
        reminderMessage = "日历已写入，但系统提醒安排失败，请检查通知权限。";
      }
      Alert.alert("日历与提醒", `${task.title} 已创建或更新。\n${reminderMessage}`);
    } catch (error) {
      Alert.alert("加入日历失败", error.message);
    }
  }
}

function LoadingView() { return <SafeAreaView style={styles.loading}><ActivityIndicator size="large" color={colors.accent} /><Text style={styles.muted}>正在打开 Sherlly…</Text></SafeAreaView>; }
function Notice({ text }) { return <View style={styles.notice}><Text style={styles.noticeText}>{text}</Text></View>; }
function TabButton({ icon, label, active, onPress }) { return <Pressable style={styles.tabButton} onPress={onPress}><Text style={[styles.tabIcon, active && styles.tabIconActive]}>{icon}</Text><Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text></Pressable>; }
function Choice({ active, icon, label, onPress }) { return <Pressable style={[styles.choice, active && styles.choiceActive]} onPress={onPress}>{icon ? <Text style={[styles.choiceIcon, active && styles.choiceIconActive]}>{icon}</Text> : null}<Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text></Pressable>; }
function ChoiceRow({ items, value, onChange }) { return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>{items.map((item) => <Choice key={item.value} active={value === item.value} label={item.label} onPress={() => onChange(item.value)} />)}</ScrollView>; }
function Field({ label, children }) { return <View><Text style={styles.fieldLabel}>{label}</Text>{children}</View>; }

function AuthScreen({ busy, message, onSubmit }) {
  const [mode, setMode] = useState("login"); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [displayName, setDisplayName] = useState("");
  return <SafeAreaView style={styles.safeArea}><KeyboardAvoidingView style={styles.authWrap} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.authCard}><Text style={styles.authLogo}>Sherlly</Text><Text style={styles.authTitle}>{mode === "login" ? "登录你的工作空间" : "创建 Sherlly 账号"}</Text><Text style={styles.authHint}>手机端与 PC 端共享任务、日报、笔记、工具和同步数据。</Text>{mode === "register" ? <TextInput style={styles.input} placeholder="显示名称" placeholderTextColor={colors.muted} value={displayName} onChangeText={setDisplayName} /> : null}<TextInput style={styles.input} placeholder="账号" placeholderTextColor={colors.muted} autoCapitalize="none" value={username} onChangeText={setUsername} /><TextInput style={styles.input} placeholder="密码" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword} />{message ? <Notice text={message} /> : null}<Pressable style={styles.primaryButton} disabled={busy} onPress={() => onSubmit(mode, { username, password, displayName })}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>{mode === "login" ? "登录" : "注册"}</Text>}</Pressable><Pressable onPress={() => setMode(mode === "login" ? "register" : "login")}><Text style={styles.linkText}>{mode === "login" ? "还没有账号？创建一个" : "已有账号？返回登录"}</Text></Pressable></View></KeyboardAvoidingView></SafeAreaView>;
}

function HomeScreen({ tasks, onAdd, onEdit, onComplete, onCalendar }) {
  const focusTasks = useMemo(() => tasks.filter(isActiveTask).sort((left, right) => getTaskSortTime(left) - getTaskSortTime(right)).slice(0, 20), [tasks]);
  const doneCount = tasks.filter((task) => task.status === "done").length;
  return <View style={styles.screen}><View style={styles.homeTitleRow}><View><Text style={styles.screenTitle}>今日重点</Text><Text style={styles.muted}>{focusTasks.length} 项待处理 · {doneCount} 项已完成</Text></View><Pressable style={styles.smallButton} onPress={onAdd}><Text style={styles.smallButtonText}>快速记录</Text></Pressable></View><FlatList data={focusTasks} keyExtractor={(item) => item.id} contentContainerStyle={focusTasks.length ? styles.list : styles.emptyList} renderItem={({ item }) => <TaskCard task={item} onEdit={onEdit} onComplete={() => onComplete(item)} onCalendar={() => onCalendar(item)} />} ListEmptyComponent={<EmptyHome onAdd={onAdd} />} /></View>;
}

function TaskBoardScreen({ tasks, onEdit, onAdd, onUpdate, onDelete, onCalendar }) {
  const [keyword, setKeyword] = useState(""); const [filter, setFilter] = useState("active");
  const visibleTasks = useMemo(() => tasks.filter((task) => filter === "active" ? isActiveTask(task) : filter === "all" ? true : task.status === filter).filter((task) => `${task.title} ${task.note || ""} ${(task.tags || []).join(" ")}`.toLowerCase().includes(keyword.toLowerCase())).sort((left, right) => getTaskSortTime(left) - getTaskSortTime(right)), [tasks, filter, keyword]);
  return <View style={styles.screen}><View style={styles.inlineControls}><TextInput style={[styles.input, styles.searchInput]} placeholder="搜索标题、备注或标签" placeholderTextColor={colors.muted} value={keyword} onChangeText={setKeyword} /><Pressable style={styles.smallButton} onPress={onAdd}><Text style={styles.smallButtonText}>新增</Text></Pressable></View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>{[["active", "未完成"], ["all", "全部"], ...taskStatuses.map((item) => [item.value, item.label])].map(([value, label]) => <Choice key={value} active={filter === value} icon={taskFilterIcons[value] || "•"} label={label} onPress={() => setFilter(value)} />)}</ScrollView><FlatList data={visibleTasks} keyExtractor={(item) => item.id} contentContainerStyle={styles.list} renderItem={({ item }) => <TaskCard task={item} onEdit={onEdit} onComplete={() => onUpdate(item, { status: "done", completedAt: new Date().toISOString() }, "完成任务")} onCalendar={() => onCalendar(item)} onStart={() => onUpdate(item, { status: item.status === "done" ? "todo" : "doing", completedAt: "" }, item.status === "done" ? "重新开始" : "开始执行")} onStatusChange={(status) => onUpdate(item, { status, completedAt: status === "done" ? new Date().toISOString() : "" }, status === "done" ? "完成任务" : "切换任务状态")} onDelete={() => onDelete(item)} />} ListEmptyComponent={<EmptyHome onAdd={onAdd} />} /></View>;
}

function TaskCard({ task, onEdit, onComplete, onCalendar, onStart, onStatusChange, onDelete }) {
  const reminderWindow = getTaskReminderWindow(task); const overdue = isOverdue(task); const progress = getDailyProgress(task);
  return <View style={styles.taskCard}><Pressable style={styles.taskMain} onPress={() => onEdit(task)}><View style={styles.taskTitleRow}><Text style={styles.taskTitle}>{task.title}</Text><Text style={[styles.priority, task.priority === "high" && styles.priorityHigh]}>{getPriorityMeta(task.priority).label}</Text></View><Text style={[styles.taskMeta, overdue && styles.dangerText]}>{getStatusMeta(task.status).label}{task.dueAt ? ` · 截止 ${formatDate(task.dueAt)}` : " · 未设置截止时间"}</Text>{task.owner ? <Text style={styles.taskMeta}>负责人：{task.owner}</Text> : null}{reminderWindow.reminderStartAt ? <Text style={styles.reminderMeta}>持续提醒：{formatDate(reminderWindow.reminderStartAt)} - {formatDate(reminderWindow.reminderEndAt)}</Text> : null}{task.dailySlots?.length ? <Text style={styles.reminderMeta}>每日进度：{progress.completed}/{progress.total}</Text> : null}{task.note ? <Text style={styles.taskNote} numberOfLines={2}>{task.note}</Text> : null}</Pressable><View style={styles.taskActions}>{onStatusChange ? <Pressable style={styles.actionButton} onPress={() => onStatusChange(task.status === "done" ? "todo" : "done")}><Text style={styles.actionText}>{task.status === "done" ? "重新开始" : "完成"}</Text></Pressable> : <Pressable style={styles.actionButton} onPress={onComplete}><Text style={styles.actionText}>完成</Text></Pressable>}{onStart ? <Pressable style={styles.actionButton} onPress={onStart}><Text style={styles.actionText}>{task.status === "done" ? "重新开始" : task.status === "doing" ? "继续" : "开始执行"}</Text></Pressable> : null}<Pressable style={styles.actionButton} onPress={onCalendar}><Text style={styles.actionText}>日历</Text></Pressable>{onDelete ? <Pressable style={[styles.actionButton, styles.dangerButton]} onPress={onDelete}><Text style={styles.dangerText}>删除</Text></Pressable> : null}</View></View>;
}

function EmptyHome({ onAdd }) { return <View style={styles.emptyState}><Text style={styles.emptyTitle}>还没有待办</Text><Text style={styles.muted}>把第一件事记下来，Sherlly 会按时间提醒你。</Text><Pressable style={styles.primaryButton} onPress={onAdd}><Text style={styles.primaryButtonText}>新增任务</Text></Pressable></View>; }

function TaskEditor({ task, onClose, onSave }) {
  const [title, setTitle] = useState(task?.title || ""); const [note, setNote] = useState(task?.note || ""); const [owner, setOwner] = useState(task?.owner || ""); const [tags, setTags] = useState(task?.tags || ""); const [priority, setPriority] = useState(task?.priority || "normal"); const [status, setStatus] = useState(task?.status || "todo"); const [workDomain, setWorkDomain] = useState(task?.workDomain || "other"); const [waitingFor, setWaitingFor] = useState(task?.waitingFor || ""); const [dueAt, setDueAt] = useState(parseDateInput(task?.dueAt)); const [reminderStartAt, setReminderStartAt] = useState(parseDateInput(task?.reminderStartAt)); const [reminderEndAt, setReminderEndAt] = useState(parseDateInput(task?.reminderEndAt)); const [dailySlotValues, setDailySlotValues] = useState(task?.dailySlotValues || []); const [pickerField, setPickerField] = useState(""); const [pickerMode, setPickerMode] = useState(Platform.OS === "ios" ? "datetime" : "date"); const [pendingPickerDate, setPendingPickerDate] = useState(null); const [saving, setSaving] = useState(false);
  const pickerValue = pickerField === "dueAt" ? dueAt : pickerField === "reminderStartAt" ? reminderStartAt : reminderEndAt;
  function closePicker() { setPickerField(""); setPendingPickerDate(null); setPickerMode(Platform.OS === "ios" ? "datetime" : "date"); }
  function openPicker(field) { setPendingPickerDate(null); setPickerMode(Platform.OS === "ios" ? "datetime" : "date"); setPickerField(field); }
  function setPickerResult(field, date) { if (field === "dueAt") setDueAt(date); if (field === "reminderStartAt") setReminderStartAt(date); if (field === "reminderEndAt") setReminderEndAt(date); }
  function handlePickerChange(event, date) {
    const field = pickerField;
    if (event?.type === "dismissed" || !date) { closePicker(); return; }
    if (Platform.OS === "android" && pickerMode === "date") {
      setPendingPickerDate(date);
      setPickerMode("time");
      return;
    }
    if (Platform.OS === "android" && pickerMode === "time" && pendingPickerDate) {
      const combined = new Date(pendingPickerDate);
      combined.setHours(date.getHours(), date.getMinutes(), 0, 0);
      setPickerResult(field, combined);
    } else {
      setPickerResult(field, date);
    }
    closePicker();
  }
  async function submit() {
    if (!title.trim()) return Alert.alert("还差一步", "请填写任务标题");
    if (Boolean(reminderStartAt) !== Boolean(reminderEndAt)) return Alert.alert("提醒时间不完整", "请同时设置提醒开始时间和提醒结束时间，或都不设置。");
    if (reminderStartAt && reminderEndAt && reminderEndAt.getTime() <= reminderStartAt.getTime()) return Alert.alert("提醒时间无效", "提醒结束时间必须晚于开始时间。");
    setSaving(true);
    try { await onSave({ ...(task || {}), title: title.trim(), note: note.trim(), owner: owner.trim(), tags, priority, status, workDomain, waitingFor: waitingFor.trim(), dueAt: dueAt?.toISOString() || "", reminderStartAt: reminderStartAt?.toISOString() || "", reminderEndAt: reminderEndAt?.toISOString() || "", dailySlotValues, source: task?.source || "手机速记" }); } catch (error) { Alert.alert("保存失败", error.message); } finally { setSaving(false); }
  }
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalBackdrop}><KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.editorCard}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{task ? "编辑任务" : "新增任务"}</Text><Pressable onPress={onClose}><Text style={styles.closeText}>关闭</Text></Pressable></View><ScrollView contentContainerStyle={styles.editorContent}><Field label="标题"><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="例如：跟进客户报价" placeholderTextColor={colors.muted} /></Field><Field label="备注"><TextInput style={[styles.input, styles.multiline]} multiline value={note} onChangeText={setNote} placeholder="补充上下文、交付标准或下一步" placeholderTextColor={colors.muted} /></Field><Field label="负责人"><TextInput style={styles.input} value={owner} onChangeText={setOwner} placeholder="自己 / 同事 / 客户" placeholderTextColor={colors.muted} /></Field><Field label="标签"><TextInput style={styles.input} value={tags} onChangeText={setTags} placeholder="用逗号分隔" placeholderTextColor={colors.muted} /></Field><Field label="优先级"><ChoiceRow items={priorities} value={priority} onChange={setPriority} /></Field><Field label="状态"><ChoiceRow items={taskStatuses} value={status} onChange={setStatus} /></Field><Field label="工作领域"><ChoiceRow items={workDomains} value={workDomain} onChange={setWorkDomain} /></Field>{status === "waiting" ? <Field label="等待谁或什么"><TextInput style={styles.input} value={waitingFor} onChangeText={setWaitingFor} placeholder="例如：客户确认" placeholderTextColor={colors.muted} /></Field> : null}<Field label="截止时间"><Pressable style={styles.dateButton} onPress={() => openPicker("dueAt")}><Text style={styles.dateText}>{dueAt ? formatDate(dueAt) : "不设置截止时间"}</Text></Pressable>{dueAt ? <Pressable onPress={() => setDueAt(null)}><Text style={styles.linkText}>清除截止时间</Text></Pressable> : null}</Field><Field label="提醒开始时间"><Pressable style={styles.dateButton} onPress={() => openPicker("reminderStartAt")}><Text style={styles.dateText}>{reminderStartAt ? formatDate(reminderStartAt) : "不设置提醒开始时间"}</Text></Pressable>{reminderStartAt ? <Pressable onPress={() => setReminderStartAt(null)}><Text style={styles.linkText}>清除提醒开始时间</Text></Pressable> : null}</Field><Field label="提醒结束时间"><Pressable style={styles.dateButton} onPress={() => openPicker("reminderEndAt")}><Text style={styles.dateText}>{reminderEndAt ? formatDate(reminderEndAt) : "不设置提醒结束时间"}</Text></Pressable>{reminderEndAt ? <Pressable onPress={() => setReminderEndAt(null)}><Text style={styles.linkText}>清除提醒结束时间</Text></Pressable> : null}</Field><Field label="每日执行时段"><View style={styles.wrapRow}>{dailySlots.map((slot) => <Choice key={slot.value} active={dailySlotValues.includes(slot.value)} label={slot.label} onPress={() => setDailySlotValues((current) => current.includes(slot.value) ? current.filter((value) => value !== slot.value) : [...current, slot.value])} />)}</View></Field>{pickerField ? <DateTimePicker key={`${pickerField}-${pickerMode}`} value={pickerMode === "time" && pendingPickerDate ? pendingPickerDate : pickerValue || new Date(Date.now() + 60 * 60 * 1000)} mode={pickerMode} display={Platform.OS === "ios" ? "spinner" : "default"} onChange={handlePickerChange} /> : null}<Pressable style={styles.primaryButton} disabled={saving} onPress={submit}>{saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>保存任务</Text>}</Pressable></ScrollView></View></KeyboardAvoidingView></View></Modal>;
}
