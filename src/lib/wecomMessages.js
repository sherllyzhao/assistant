import { createClipboardCandidates, inferTaskIntelligence } from "./domain.js";

export const WECOM_SOURCE = "企业微信应用";
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

export function createWeComCandidates(message, receivedAt = new Date()) {
  const sentAt = new Date(Number(message.createTime) * 1000);
  const detectedAt = Number.isFinite(sentAt.getTime()) ? sentAt : receivedAt;
  const { candidates, vaultCandidates } = createClipboardCandidates({ text: message.content }, detectedAt);
  const sourceMessageId = message.toUserName + ":" + message.agentId + ":" + message.messageId;
  const metadata = {
    source: WECOM_SOURCE,
    sourceMessageId,
    sourceMemberId: message.fromUserName,
  };

  return {
    messageId: sourceMessageId,
    candidates: candidates.map((candidate, index) => {
      // Shift local Date methods to Shanghai wall time, then restore UTC.
      const wallClock = new Date(detectedAt.getTime() + SHANGHAI_OFFSET_MS + detectedAt.getTimezoneOffset() * 60000);
      const analysis = inferTaskIntelligence(candidate.text, wallClock);
      for (const field of ["dueAt", "reminderStartAt", "reminderEndAt"]) {
        if (analysis[field]) {
          const parsed = new Date(analysis[field]);
          analysis[field] = new Date(parsed.getTime() - SHANGHAI_OFFSET_MS - parsed.getTimezoneOffset() * 60000).toISOString();
        }
      }
      return {
        ...candidate,
        ...metadata,
        id: "wecom:" + sourceMessageId + ":" + index,
        analysis: { ...analysis, method: "rules", timezone: "Asia/Shanghai" },
      };
    }),
    vaultCandidates: vaultCandidates.map((candidate, index) => ({
      ...candidate,
      ...metadata,
      id: "wecom-vault:" + sourceMessageId + ":" + index,
      title: "企业微信疑似敏感内容",
      hint: "检测到疑似敏感内容，原文未保存",
    })),
  };
}
