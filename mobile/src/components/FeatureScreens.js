import { useEffect, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import {
  createAiWorkspaceAnswer,
  createDailyReport,
  createScheduleSuggestions,
  createTaskOrganizingSuggestions,
  externalConnectionProviders,
  externalConnectionStatuses,
  getVaultCategoryMeta,
  maskSecretValue,
  toolCategories,
} from "../lib/shared.js";
import { colors, styles } from "../mobileStyles.js";
import { cancelPunchNotifications, schedulePunchNotifications } from "../lib/notifications.js";
import { createPunchSnapshot, getBeijingCalendar, normalizePunchSettings, PUNCH_LABELS, queryPunches } from "../lib/punchReminders.js";
import { clearPunchStorage, loadPunchCredentials, loadPunchSettings, savePunchCredentials, savePunchSettings } from "../lib/punchStorage.js";

const moduleCards = [
  ["assistant", "AI工作台", "本地任务分析"], ["memory", "长期记忆", "统计与整理"], ["vault", "安全速记", "加密保存"],
  ["report", "工作日报", "日报与日志"], ["notebook", "笔记本", "工作上下文"], ["tools", "工具库", "常用工具"],
  ["connections", "外部连接", "授权管理"], ["reminders", "每日提醒", "周期提醒"],
];

export function MoreScreen({ onOpen }) {
  return <ScrollView contentContainerStyle={styles.moreScreen}><Text style={styles.screenTitle}>全部功能</Text><Text style={styles.muted}>PC 端的业务工作台已迁移到移动端，快捷键、拖拽和本机路径打开等桌面专属能力仍按设备能力处理。</Text><View style={styles.featureGrid}>{moduleCards.map(([value, title, hint]) => <Pressable key={value} style={styles.featureCard} onPress={() => onOpen(value)}><Text style={styles.featureTitle}>{title}</Text><Text style={styles.featureHint}>{hint}</Text></Pressable>)}</View></ScrollView>;
}

function MetricRow({ metrics = {} }) {
  return <View style={styles.metricRow}>{Object.entries(metrics).slice(0, 4).map(([key, value]) => <View key={key} style={styles.metric}><Text style={styles.metricValue}>{String(value)}</Text><Text style={styles.metricLabel}>{key}</Text></View>)}</View>;
}

export function AssistantScreen({ data }) {
  const [query, setQuery] = useState(""); const [answer, setAnswer] = useState(null);
  const presets = ["今天还有什么没完成？", "本周最重要的事情是什么？", "等待他人的事情有哪些？"];
  function ask(value = query) { setAnswer(createAiWorkspaceAnswer(data.tasks, data.logs, value)); }
  return <ScrollView contentContainerStyle={styles.page}><Text style={styles.screenTitle}>AI工作台</Text><Text style={styles.muted}>回答基于当前同步到手机的任务和日志，不分析安全速记。</Text><View style={styles.presetWrap}>{presets.map((item) => <Pressable key={item} style={styles.presetButton} onPress={() => { setQuery(item); ask(item); }}><Text style={styles.presetText}>{item}</Text></Pressable>)}</View><TextInput style={[styles.input, styles.multiline]} multiline value={query} onChangeText={setQuery} placeholder="输入你的工作问题" placeholderTextColor={colors.muted} /><Pressable style={styles.primaryButton} onPress={() => ask()}><Text style={styles.primaryButtonText}>开始分析</Text></Pressable>{answer ? <View style={styles.panel}><Text style={styles.panelTitle}>{answer.title}</Text><Text style={styles.bodyText}>{answer.summary}</Text><MetricRow metrics={answer.metrics} />{answer.primaryTasks?.length ? <><Text style={styles.sectionTitle}>建议关注</Text>{answer.primaryTasks.map((task) => <Text key={task.id} style={styles.listLine}>• {task.title}</Text>)}</> : null}{answer.tips?.map((tip) => <Text key={tip} style={styles.reminderMeta}>{tip}</Text>)}</View> : null}</ScrollView>;
}

export function MemoryScreen({ tasks, onUpdate }) {
  const memory = useMemo(() => createWorkMemoryLibrary(tasks), [tasks]);
  const suggestions = useMemo(() => createTaskOrganizingSuggestions(tasks), [tasks]);
  return <ScrollView contentContainerStyle={styles.page}><Text style={styles.screenTitle}>长期记忆</Text><Text style={styles.muted}>这是从历史任务重算的统计结果，不会形成隐式画像。</Text><View style={styles.panel}><Text style={styles.panelTitle}>统计概览</Text><MetricRow metrics={memory.metrics} /></View>{memory.contacts?.map((item) => <View key={`contact-${item.name}`} style={styles.panel}><Text style={styles.panelTitle}>{item.name}</Text><Text style={styles.bodyText}>累计 {item.total} 条任务，当前 {item.active} 条未完成。</Text></View>)}{memory.schedulePatterns?.map((item) => <View key={`pattern-${item.title}`} style={styles.panel}><Text style={styles.panelTitle}>{item.title}</Text><Text style={styles.bodyText}>{item.detail}</Text></View>)}{memory.staleWarnings?.map((item) => <View key={item.task.id} style={styles.panel}><Text style={styles.panelTitle}>长期未动任务</Text><Text style={styles.bodyText}>{item.warning}</Text><Pressable style={styles.actionButton} onPress={() => onUpdate(item.task, { priority: "low" }, "调整长期未动任务优先级")}><Text style={styles.actionText}>降为低优先级</Text></Pressable></View>)}{suggestions?.length ? <View style={styles.panel}><Text style={styles.panelTitle}>AI任务整理建议</Text>{suggestions.slice(0, 8).map((suggestion) => <Text key={suggestion.id || suggestion.title} style={styles.listLine}>• {suggestion.title || suggestion.reason}</Text>)}</View> : null}</ScrollView>;
}

export function ReportScreen({ tasks, logs }) {
  const [range, setRange] = useState("today");
  const report = useMemo(() => createDailyReport(tasks, logs, range), [tasks, logs, range]);
  const schedule = useMemo(() => createScheduleSuggestions(tasks, [], new Date()), [tasks]);
  return <ScrollView contentContainerStyle={styles.page}><Text style={styles.screenTitle}>工作日报</Text><View style={styles.wrapRow}>{[["today", "今天"], ["week", "本周"], ["month", "本月"]].map(([value, label]) => <Choice key={value} active={range === value} label={label} onPress={() => setRange(value)} />)}</View><View style={styles.panel}><MetricRow metrics={report.metrics} /><Text style={styles.sectionTitle}>已完成事项</Text>{(report.sections.completedTasks || []).slice(0, 10).map((task) => <Text key={task.id} style={styles.listLine}>• {task.title}</Text>)}<Text style={styles.sectionTitle}>未完成事项</Text>{(report.sections.activeTasks || []).slice(0, 10).map((task) => <Text key={task.id} style={styles.listLine}>• {task.title}</Text>)}</View>{schedule?.suggestions?.length ? <View style={styles.panel}><Text style={styles.panelTitle}>今日安排建议</Text>{schedule.suggestions.slice(0, 6).map((item) => <Text key={item.id} style={styles.listLine}>• {item.title}：{item.reason}</Text>)}</View> : null}<View style={styles.panel}><Text style={styles.panelTitle}>日志明细</Text>{(report.sections.recentLogs || []).map((log) => <Text key={log.id} style={styles.listLine}>{log.action}{log.detail ? ` · ${log.detail}` : ""}</Text>)}</View></ScrollView>;
}

export function VaultScreen({ items, revealed, onUnlock, onSave, onDelete }) {
  const [editor, setEditor] = useState(null); const [keyword, setKeyword] = useState("");
  const visible = items.filter((item) => item.title.toLowerCase().includes(keyword.toLowerCase()));
  return <ScrollView contentContainerStyle={styles.page}><View style={styles.homeTitleRow}><View><Text style={styles.screenTitle}>安全速记</Text><Text style={styles.muted}>密文同步，解锁后短时展示。</Text></View><Pressable style={styles.smallButton} onPress={() => setEditor({})}><Text style={styles.smallButtonText}>新增</Text></Pressable></View><TextInput style={styles.input} value={keyword} onChangeText={setKeyword} placeholder="搜索标题" placeholderTextColor={colors.muted} />{visible.map((item) => <View key={item.id} style={styles.panel}><View style={styles.taskTitleRow}><Text style={styles.panelTitle}>{item.title}</Text><Text style={styles.priority}>{getVaultCategoryMeta(item.category).label}</Text></View><Text style={styles.muted}>账号：{revealed[item.id]?.accounts?.[0]?.username || item.usernameHint || "已加密"}</Text><Text style={styles.bodyText}>密码：{revealed[item.id]?.accounts?.[0]?.password || maskSecretValue("已加密")}</Text><View style={styles.taskActions}><Pressable style={styles.actionButton} onPress={() => onUnlock(item)}><Text style={styles.actionText}>{revealed[item.id] ? "重新解锁" : "解锁"}</Text></Pressable><Pressable style={styles.actionButton} onPress={() => setEditor({ ...item, editing: true, ...revealed[item.id]?.accounts?.[0] })}><Text style={styles.actionText}>编辑</Text></Pressable><Pressable style={[styles.actionButton, styles.dangerButton]} onPress={() => onDelete(item)}><Text style={styles.dangerText}>删除</Text></Pressable></View></View>)}{!visible.length ? <EmptyBlock text="还没有安全速记" /> : null}{editor ? <VaultEditor item={editor.editing ? editor : null} onClose={() => setEditor(null)} onSave={async (draft) => { await onSave(draft, editor.editing ? editor : null); setEditor(null); }} /> : null}</ScrollView>;
}

function VaultEditor({ item, onClose, onSave }) {
  const [title, setTitle] = useState(item?.title || ""); const [category, setCategory] = useState(item?.category || "website"); const [username, setUsername] = useState(item?.username || ""); const [password, setPassword] = useState(""); const [url, setUrl] = useState(""); const [note, setNote] = useState(""); const [saving, setSaving] = useState(false);
  async function submit() { if (!title.trim()) return Alert.alert("还差一步", "请填写标题"); setSaving(true); try { await onSave({ title, category, username, password, url, note }); } catch (error) { Alert.alert("保存失败", error.message); } finally { setSaving(false); } }
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalBackdrop}><KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.editorCard}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{item ? "编辑安全速记" : "新增安全速记"}</Text><Pressable onPress={onClose}><Text style={styles.closeText}>关闭</Text></Pressable></View><ScrollView contentContainerStyle={styles.editorContent}><Field label="标题"><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="例如：客户后台" placeholderTextColor={colors.muted} /></Field><Field label="分类"><View style={styles.wrapRow}>{["website", "client", "software", "network", "ftp", "api", "other"].map((value) => <Choice key={value} active={category === value} label={getVaultCategoryMeta(value).label} onPress={() => setCategory(value)} />)}</View></Field><Field label="账号"><TextInput style={styles.input} value={username} onChangeText={setUsername} placeholder="账号或用户名" placeholderTextColor={colors.muted} /></Field><Field label="密码 / Token"><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder={item ? "留空表示保留原密文" : "至少 6 位"} placeholderTextColor={colors.muted} /></Field><Field label="网址"><TextInput style={styles.input} value={url} onChangeText={setUrl} placeholder="https://..." placeholderTextColor={colors.muted} /></Field><Field label="备注"><TextInput style={[styles.input, styles.multiline]} multiline value={note} onChangeText={setNote} placeholder="不会进入工作日志" placeholderTextColor={colors.muted} /></Field><Pressable style={styles.primaryButton} disabled={saving} onPress={submit}><Text style={styles.primaryButtonText}>{saving ? "保存中" : "保存密文"}</Text></Pressable></ScrollView></View></KeyboardAvoidingView></View></Modal>;
}

export function NotebookScreen({ notes, onSave, onDelete }) {
  const [editor, setEditor] = useState(null);
  return <ScrollView contentContainerStyle={styles.page}><View style={styles.homeTitleRow}><View><Text style={styles.screenTitle}>笔记本</Text><Text style={styles.muted}>{notes.length} 条笔记</Text></View><Pressable style={styles.smallButton} onPress={() => setEditor({})}><Text style={styles.smallButtonText}>新笔记</Text></Pressable></View>{notes.map((note) => <View key={note.id} style={styles.panel}><Text style={styles.panelTitle}>{note.title}</Text><Text style={styles.bodyText} numberOfLines={5}>{note.content}</Text><View style={styles.taskActions}><Pressable style={styles.actionButton} onPress={() => setEditor(note)}><Text style={styles.actionText}>编辑</Text></Pressable><Pressable style={[styles.actionButton, styles.dangerButton]} onPress={() => onDelete(note)}><Text style={styles.dangerText}>删除</Text></Pressable></View></View>)}{!notes.length ? <EmptyBlock text="还没有笔记" /> : null}{editor ? <NoteEditor note={editor.id ? editor : null} onClose={() => setEditor(null)} onSave={async (draft) => { await onSave(draft, editor.id ? editor : null); setEditor(null); }} /> : null}</ScrollView>;
}

function NoteEditor({ note, onClose, onSave }) {
  const [title, setTitle] = useState(note?.title || ""); const [content, setContent] = useState(note?.content || "");
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalBackdrop}><KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.editorCard}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{note ? "编辑笔记" : "新笔记"}</Text><Pressable onPress={onClose}><Text style={styles.closeText}>关闭</Text></Pressable></View><View style={styles.editorContent}><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="标题" placeholderTextColor={colors.muted} /><TextInput style={[styles.input, styles.noteInput]} multiline value={content} onChangeText={setContent} placeholder="记录工作上下文、会议结论或下一步" placeholderTextColor={colors.muted} /><Pressable style={styles.primaryButton} onPress={() => onSave({ title, content })}><Text style={styles.primaryButtonText}>保存笔记</Text></Pressable></View></View></KeyboardAvoidingView></View></Modal>;
}

export function ToolsScreen({ tools, onSave, onDelete }) {
  const [editor, setEditor] = useState(null); const [keyword, setKeyword] = useState("");
  const visible = tools.filter((tool) => `${tool.name} ${tool.path} ${tool.description}`.toLowerCase().includes(keyword.toLowerCase()));
  return <ScrollView contentContainerStyle={styles.page}><View style={styles.homeTitleRow}><View><Text style={styles.screenTitle}>工具库</Text><Text style={styles.muted}>与 PC 端同步常用工具信息</Text></View><Pressable style={styles.smallButton} onPress={() => setEditor({})}><Text style={styles.smallButtonText}>添加</Text></Pressable></View><TextInput style={styles.input} value={keyword} onChangeText={setKeyword} placeholder="搜索名称、路径或说明" placeholderTextColor={colors.muted} />{visible.map((tool) => <View key={tool.id} style={styles.panel}><Text style={styles.panelTitle}>{tool.name}</Text><Text style={styles.bodyText}>{tool.path}</Text><Text style={styles.muted}>{tool.description || "无说明"} · {toolCategories.find((item) => item.value === tool.category)?.label || "其他"}</Text><View style={styles.taskActions}><Pressable style={styles.actionButton} onPress={() => setEditor(tool)}><Text style={styles.actionText}>编辑</Text></Pressable><Pressable style={[styles.actionButton, styles.dangerButton]} onPress={() => onDelete(tool)}><Text style={styles.dangerText}>删除</Text></Pressable></View></View>)}{!visible.length ? <EmptyBlock text="还没有工具" /> : null}{editor ? <ToolEditor tool={editor.id ? editor : null} onClose={() => setEditor(null)} onSave={async (draft) => { await onSave(draft, editor.id ? editor : null); setEditor(null); }} /> : null}</ScrollView>;
}

function ToolEditor({ tool, onClose, onSave }) {
  const [name, setName] = useState(tool?.name || ""); const [path, setPath] = useState(tool?.path || ""); const [description, setDescription] = useState(tool?.description || ""); const [category, setCategory] = useState(tool?.category || "other");
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalBackdrop}><KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.editorCard}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{tool ? "编辑工具" : "添加工具"}</Text><Pressable onPress={onClose}><Text style={styles.closeText}>关闭</Text></Pressable></View><ScrollView contentContainerStyle={styles.editorContent}><TextInput style={styles.input} value={name} onChangeText={setName} placeholder="工具名称" placeholderTextColor={colors.muted} /><TextInput style={styles.input} value={path} onChangeText={setPath} placeholder="路径、命令或网址" placeholderTextColor={colors.muted} /><TextInput style={[styles.input, styles.multiline]} multiline value={description} onChangeText={setDescription} placeholder="描述" placeholderTextColor={colors.muted} /><View style={styles.wrapRow}>{toolCategories.map((item) => <Choice key={item.value} active={category === item.value} label={item.label} onPress={() => setCategory(item.value)} />)}</View><Pressable style={styles.primaryButton} onPress={() => onSave({ name, path, description, category })}><Text style={styles.primaryButtonText}>保存工具</Text></Pressable></ScrollView></View></KeyboardAvoidingView></View></Modal>;
}

export function ConnectionsScreen({ settings, onChange }) {
  const connections = Array.isArray(settings?.externalConnections) ? settings.externalConnections : [];
  function toggle(provider) {
    const current = connections.find((item) => item.provider === provider.value);
    const next = current ? connections.filter((item) => item.provider !== provider.value) : [...connections, { id: `connection_${Date.now()}`, provider: provider.value, status: "consent-granted", scopes: provider.scopes, updatedAt: new Date().toISOString() }];
    onChange({ ...settings, externalConnections: next });
  }
  return <ScrollView contentContainerStyle={styles.page}><Text style={styles.screenTitle}>外部连接</Text><Text style={styles.muted}>移动端管理授权意图和连接状态，实际 OAuth 能力按服务端配置启用。</Text>{externalConnectionProviders.map((provider) => { const current = connections.find((item) => item.provider === provider.value); return <View key={provider.value} style={styles.panel}><Text style={styles.panelTitle}>{provider.label}</Text><Text style={styles.bodyText}>{provider.purpose}</Text><Text style={styles.muted}>状态：{externalConnectionStatuses.find((item) => item.value === current?.status)?.label || "未连接"}</Text><Pressable style={current ? styles.secondaryButton : styles.primaryButton} onPress={() => toggle(provider)}><Text style={current ? styles.secondaryButtonText : styles.primaryButtonText}>{current ? "撤销连接" : "确认连接"}</Text></Pressable></View>; })}</ScrollView>;
}

export function RemindersScreen({ reminders, onSave, onDelete }) {
  const [editor, setEditor] = useState(null);
  return <ScrollView contentContainerStyle={styles.page}><View style={styles.homeTitleRow}><View><Text style={styles.screenTitle}>每日提醒</Text><Text style={styles.muted}>提醒定义会同步到账号数据</Text></View><Pressable style={styles.smallButton} onPress={() => setEditor({})}><Text style={styles.smallButtonText}>新增</Text></Pressable></View><PunchRemindersPanel />{reminders.map((reminder) => <View key={reminder.id} style={styles.panel}><Text style={styles.panelTitle}>{reminder.title}</Text><Text style={styles.bodyText}>{reminder.time} · {reminder.days.map((day) => ["日", "一", "二", "三", "四", "五", "六"][day]).join("、")}</Text><View style={styles.taskActions}><Pressable style={styles.actionButton} onPress={() => setEditor(reminder)}><Text style={styles.actionText}>编辑</Text></Pressable><Pressable style={styles.actionButton} onPress={() => onSave({ ...reminder, enabled: !reminder.enabled }, reminder)}><Text style={styles.actionText}>{reminder.enabled ? "停用" : "启用"}</Text></Pressable><Pressable style={[styles.actionButton, styles.dangerButton]} onPress={() => onDelete(reminder)}><Text style={styles.dangerText}>删除</Text></Pressable></View></View>)}{!reminders.length ? <EmptyBlock text="还没有每日提醒" /> : null}{editor ? <ReminderEditor reminder={editor.id ? editor : null} onClose={() => setEditor(null)} onSave={async (draft) => { await onSave(draft, editor.id ? editor : null); setEditor(null); }} /> : null}</ScrollView>;
}

function PunchRemindersPanel() {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function readState() {
    try {
      setError("");
      const settings = await loadPunchSettings();
      const credentials = await loadPunchCredentials();
      if (!credentials.cookie || !credentials.tokens) {
        setState(createPunchSnapshot(settings, { configured: false }));
        return;
      }
      const date = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      const response = await queryPunches(credentials.cookie, credentials.tokens, date);
      const now = Date.now();
      const beijing = new Date(now + 8 * 3600_000).toISOString();
      setState(createPunchSnapshot(settings, { ...response, configured: true, date, checkedAt: now, checkedTime: beijing.slice(11, 16) }, now));
      setError("");
    } catch (currentError) {
      setError(currentError.message || "无法读取打卡状态，请重试。");
    }
  }

  useEffect(() => {
    let active = true;
    const load = async () => { if (active) await readState(); };
    load();
    const timer = setInterval(load, 60_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  async function saveDraft() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      const currentCredentials = await loadPunchCredentials();
      const nextSettings = normalizePunchSettings(draft.settings);
      if (!nextSettings) throw new Error("请选择重复日期，并按早、中、晚顺序设置时间。");
      const nextCookie = draft.cookie.trim() || currentCredentials.cookie;
      const nextTokens = draft.tokens.trim() || currentCredentials.tokens;
      const response = await queryPunches(nextCookie, nextTokens, getBeijingCalendar().date);
      if (response.error) throw new Error(response.error);
      await savePunchCredentials(nextCookie, nextTokens);
      await savePunchSettings(nextSettings);
      await schedulePunchNotifications(nextSettings);
      setDraft(null);
      await readState();
    } catch (currentError) {
      setError(currentError.message || "打卡设置保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled() {
    if (!state || busy) return;
    setBusy(true);
    try {
      const settings = await savePunchSettings({ ...state.settings, enabled: !state.settings.enabled });
      if (settings.enabled) await schedulePunchNotifications(settings);
      else await cancelPunchNotifications();
      await readState();
    } catch (currentError) {
      setError(currentError.message || "无法切换智能打卡，请重试。");
    } finally {
      setBusy(false);
    }
  }

  async function clearConfig() {
    Alert.alert("清除智能打卡", "将删除本机 Cookie、tokens 和时间设置，并取消打卡通知。", [
      { text: "取消", style: "cancel" },
      { text: "清除", style: "destructive", onPress: async () => {
        setBusy(true);
        try {
          await clearPunchStorage();
          await cancelPunchNotifications();
          setDraft(null);
          await readState();
        } catch (currentError) {
          setError(currentError.message || "清除失败，请重试。");
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }

  if (!state) return <View style={styles.panel}><Text style={styles.panelTitle}>智能打卡提醒</Text><Text style={styles.muted}>正在读取打卡状态…</Text></View>;
  const total = state.slots.filter((slot) => slot.punched).length;
  const status = !state.configured ? "未配置" : state.blocked ? "核验暂停" : !state.today ? "今日休息" : total === 3 ? "今日已完成" : "到点核验，缺卡会提醒";
  const checked = state.checkedAt ? new Date(state.checkedAt).toLocaleTimeString("zh-CN", { hour12: false }) : "";
  const activeDraft = draft || { settings: state.settings, cookie: "", tokens: "" };
  return <View style={styles.panel}><View style={styles.punchHeader}><View><Text style={styles.panelTitle}>智能打卡提醒</Text><Text style={styles.muted}>{status}{checked ? ` · 最近核验 ${checked}` : ""}</Text></View><Switch value={state.settings.enabled} disabled={busy || !state.configured} onValueChange={toggleEnabled} trackColor={{ false: colors.line, true: colors.accentSoft }} thumbColor={state.settings.enabled ? colors.accent : colors.muted} /></View><View style={styles.punchSlots}>{state.slots.map((slot) => <View key={slot.label} style={styles.punchSlot}><Text style={styles.bodyText}>{slot.label}</Text><Text style={styles.reminderMeta}>{slot.at}</Text><Text style={[styles.muted, slot.punched && styles.punchSuccess]}>{slot.punched ? `已打 ${slot.punched}` : state.error ? "无法核验" : slot.due ? "未打卡" : "未到时间"}</Text></View>)}</View>{(error || state.error) ? <Text style={styles.dangerText}>{error || state.error}</Text> : null}<Text style={styles.muted}>只查询打卡记录，不代打卡。凭据仅保存在本机 SecureStore，不参与账号同步。</Text>{draft ? <><Text style={styles.fieldLabel}>重复日期</Text><View style={styles.wrapRow}>{["日", "一", "二", "三", "四", "五", "六"].map((label, day) => <Choice key={day} active={activeDraft.settings.days.includes(day)} label={label} onPress={() => setDraft({ ...activeDraft, settings: { ...activeDraft.settings, days: activeDraft.settings.days.includes(day) ? activeDraft.settings.days.filter((value) => value !== day) : [...activeDraft.settings.days, day].sort() } })} />)}</View>{PUNCH_LABELS.map((label, index) => <View key={label}><Text style={styles.fieldLabel}>{label}</Text><TextInput style={styles.input} value={activeDraft.settings.times[index]} onChangeText={(value) => setDraft({ ...activeDraft, settings: { ...activeDraft.settings, times: activeDraft.settings.times.map((time, currentIndex) => currentIndex === index ? value : time) } })} keyboardType="numbers-and-punctuation" placeholder="09:00" placeholderTextColor={colors.muted} /></View>)}<Text style={styles.fieldLabel}>HR Cookie</Text><TextInput style={styles.input} value={activeDraft.cookie} onChangeText={(value) => setDraft({ ...activeDraft, cookie: value })} secureTextEntry autoCapitalize="none" placeholder={state.configured ? "留空沿用已保存值" : "粘贴包含 PHPSESSID 的完整 Cookie"} placeholderTextColor={colors.muted} /><Text style={styles.fieldLabel}>tokens 参数</Text><TextInput style={styles.input} value={activeDraft.tokens} onChangeText={(value) => setDraft({ ...activeDraft, tokens: value })} secureTextEntry autoCapitalize="none" placeholder={state.configured ? "留空沿用已保存值" : "粘贴 Form Data 的 tokens"} placeholderTextColor={colors.muted} /><View style={styles.taskActions}><Pressable style={styles.actionButton} disabled={busy} onPress={() => setDraft(null)}><Text style={styles.actionText}>取消</Text></Pressable><Pressable style={styles.actionButton} disabled={busy} onPress={saveDraft}><Text style={styles.actionText}>{busy ? "核验中…" : "测试并保存"}</Text></Pressable></View></> : <View style={styles.taskActions}><Pressable style={styles.actionButton} disabled={busy} onPress={readState}><Text style={styles.actionText}>立即刷新</Text></Pressable><Pressable style={styles.actionButton} disabled={busy} onPress={() => setDraft({ settings: state.settings, cookie: "", tokens: "" })}><Text style={styles.actionText}>{state.configured ? "打卡设置" : "配置打卡"}</Text></Pressable>{state.configured ? <Pressable style={[styles.actionButton, styles.dangerButton]} disabled={busy} onPress={clearConfig}><Text style={styles.dangerText}>清除配置</Text></Pressable> : null}</View>}</View>;
}

function ReminderEditor({ reminder, onClose, onSave }) {
  const [title, setTitle] = useState(reminder?.title || ""); const [time, setTime] = useState(reminder?.time || "09:00"); const [days, setDays] = useState(reminder?.days || [0, 1, 2, 3, 4, 5, 6]); const dayLabels = ["日", "一", "二", "三", "四", "五", "六"];
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalBackdrop}><KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.editorCard}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{reminder ? "编辑提醒" : "新增提醒"}</Text><Pressable onPress={onClose}><Text style={styles.closeText}>关闭</Text></Pressable></View><View style={styles.editorContent}><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="提醒内容" placeholderTextColor={colors.muted} /><TextInput style={styles.input} value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" placeholder="09:00" placeholderTextColor={colors.muted} /><Text style={styles.fieldLabel}>重复日期</Text><View style={styles.wrapRow}>{dayLabels.map((label, day) => <Choice key={day} active={days.includes(day)} label={label} onPress={() => setDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort())} />)}</View><Pressable style={styles.primaryButton} onPress={() => onSave({ title, time, days, enabled: reminder?.enabled !== false, repeatEnabled: reminder?.repeatEnabled !== false })}><Text style={styles.primaryButtonText}>保存提醒</Text></Pressable></View></View></KeyboardAvoidingView></View></Modal>;
}

export function ProfileScreen({ auth, revision, conflictPolicy, calendarAutoWriteEnabled, onConflictPolicyChange, onCalendarAutoWriteChange, onRefresh, onNotifications, onCalendar, onLogout }) {
  return <ScrollView contentContainerStyle={styles.page}><Text style={styles.screenTitle}>个人信息</Text><View style={styles.panel}><Text style={styles.panelTitle}>{auth.user?.displayName || auth.user?.username}</Text><Text style={styles.bodyText}>账号：{auth.user?.username || "已登录"}</Text><Text style={styles.muted}>当前同步 revision：{revision ?? "未加载"}</Text></View><View style={styles.panel}><SettingRow title="云端同步" description="读取 PC 端和手机端的最新数据" action="立即同步" onPress={onRefresh} /><SettingRow title="通知权限" description="允许 Sherlly 在后台展示任务提醒" action="检查" onPress={onNotifications} /><SettingRow title="系统日历" description="检查手机日历权限和可写入日历" action="检查" onPress={onCalendar} /><SettingSwitchRow title="自动写入系统日历" description="保存或同步有截止时间的未完成任务时，自动创建或更新系统日历事件" value={calendarAutoWriteEnabled} onValueChange={onCalendarAutoWriteChange} /></View><View style={styles.panel}><Text style={styles.panelTitle}>冲突处理</Text><Text style={styles.muted}>多设备同时修改时，按选择的策略重试同步。</Text><View style={styles.wrapRow}>{[["local-wins", "本地覆盖云端"], ["cloud-wins", "云端覆盖本地"], ["merge", "按时间合并"]].map(([value, label]) => <Choice key={value} active={conflictPolicy === value} label={label} onPress={() => onConflictPolicyChange?.(value)} />)}</View></View><Pressable style={styles.secondaryButton} onPress={onLogout}><Text style={styles.secondaryButtonText}>退出登录</Text></Pressable></ScrollView>;
}

function SettingRow({ title, description, action, onPress }) { return <View style={styles.settingRow}><View style={styles.flex}><Text style={styles.settingTitle}>{title}</Text><Text style={styles.muted}>{description}</Text></View><Pressable onPress={onPress}><Text style={styles.linkText}>{action}</Text></Pressable></View>; }
function SettingSwitchRow({ title, description, value, onValueChange }) { return <View style={styles.settingRow}><View style={styles.flex}><Text style={styles.settingTitle}>{title}</Text><Text style={styles.muted}>{description}</Text></View><Switch value={value} onValueChange={onValueChange} trackColor={{ false: colors.line, true: colors.accentSoft }} thumbColor={value ? colors.accent : colors.muted} /></View>; }
function Field({ label, children }) { return <View><Text style={styles.fieldLabel}>{label}</Text>{children}</View>; }
function Choice({ active, label, onPress }) { return <Pressable style={[styles.choice, active && styles.choiceActive]} onPress={onPress}><Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text></Pressable>; }
function EmptyBlock({ text }) { return <View style={styles.emptyState}><Text style={styles.emptyTitle}>{text}</Text></View>; }
