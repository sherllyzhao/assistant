import { createCandidate, detectVaultCandidatesFromText } from "../src/lib/domain.js";

const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MODERN = "2026-07-28";
const VERSIONS = [MODERN, ...LEGACY];
const SERVER = { name: "sherlly-mcp", version: "1.0.0" };
const MAX_BYTES = 64 * 1024;
const MAX_ITEMS = 20;
const MAX_TEXT = 500;
const BATCH_PATTERN = /^[a-zA-Z0-9_:.-]{1,128}$/;
const PING = {
  name: "sherlly_ping",
  description: "检查 Sherlly 连接并返回本次检测编号。不读取或写入用户数据。",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
};
const SUBMIT = {
  name: "submit_task_candidates",
  description: "仅提交用户授权的简短待办摘要到 Sherlly 候选池，待用户确认。禁止提交聊天原文或凭证。",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["batchId", "items"],
    properties: {
      batchId: { type: "string", pattern: BATCH_PATTERN.source, description: "非敏感的唯一批次号，同一批重试必须复用。" },
      items: {
        type: "array", minItems: 1, maxItems: MAX_ITEMS, uniqueItems: true,
        items: { type: "string", minLength: 1, maxLength: MAX_TEXT, description: "单行事项，可含负责人和明确日期。" },
      },
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matchesName(header, name) {
  if (!header || typeof name !== "string") return false;
  if (!header.startsWith("=?base64?") || !header.endsWith("?=")) return header === name;
  try {
    const bytes = Uint8Array.from(atob(header.slice(9, -2)), (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes) === name;
  } catch {
    return false;
  }
}

function rpc(id, payload, status = 200) {
  return Response.json({ jsonrpc: "2.0", id, ...payload }, {
    status, headers: { "Cache-Control": "no-store" },
  });
}

function failure(id, code, message, status = 200, data) {
  return rpc(id, { error: { code, message, data } }, status);
}

// Bound the actual bytes as well as Content-Length (chunked requests may omit it).
async function readMessage(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return { message: JSON.parse(text + decoder.decode()) };
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function validateItems(args) {
  if (Object.keys(args).length !== 2 || typeof args.batchId !== "string" ||
      !BATCH_PATTERN.test(args.batchId) || !Array.isArray(args.items) ||
      !args.items.length || args.items.length > MAX_ITEMS) return false;
  const unique = new Set();
  for (const text of args.items) {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT ||
        /[\u0000-\u001f\u007f\u2028\u2029]/u.test(text) ||
        /验证码|动态码|密码|password|passcode|cookie|bearer|一次性口令|\botp\b/i.test(text) ||
        detectVaultCandidatesFromText(text).length) return false;
    unique.add(text.trim());
  }
  return unique.size === args.items.length;
}

async function submitBatch(args, append) {
  // Keep arbitrary client identifiers out of the user snapshot and receipt table.
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(args.batchId));
  const messageId = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const now = new Date();
  const candidates = args.items.map((text) => ({
    ...createCandidate(text, "Sherlly MCP", now), sourceMessageId: messageId,
  }));
  return append({ messageId, candidates, vaultCandidates: [] });
}

export async function handleMcp(request, append) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) {
    return failure(null, -32600, "Expected application/json", 415);
  }
  let parsed;
  try {
    parsed = await readMessage(request);
  } catch {
    return failure(null, -32700, "Parse error", 400);
  }
  if (!parsed) return failure(null, -32600, "Request too large", 413);
  const { message } = parsed;
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string" ||
      "result" in message || "error" in message) {
    return failure(null, -32600, "Invalid Request", 400);
  }
  const { id, method, params = {} } = message;
  if (id === undefined && method.startsWith("notifications/")) return new Response(null, { status: 202 });
  if (typeof id !== "string" && !Number.isSafeInteger(id)) return failure(undefined, -32600, "Invalid id", 400);
  const version = request.headers.get("MCP-Protocol-Version");
  const metaVersion = params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (version !== null && !VERSIONS.includes(version)) {
    return failure(id, -32022, "Unsupported protocol version", 400, { supported: VERSIONS, requested: version });
  }
  const modern = version === MODERN;
  if ((modern || metaVersion !== undefined) && (!modern || metaVersion !== version ||
      request.headers.get("Mcp-Method") !== method ||
      (method === "tools/call" && !matchesName(request.headers.get("Mcp-Name"), params.name)))) {
    return failure(id, -32020, "Header mismatch", 400);
  }
  const invalid = () => failure(id, -32602, "Invalid params");
  if (!isObject(params)) return invalid();
  const result = (value) => rpc(id, { result: modern ? {
    resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": SERVER }, ...value,
  } : value });
  const noCache = modern ? { ttlMs: 0, cacheScope: "private" } : {};
  const capabilities = { tools: {} };
  if (!modern && method === "initialize") {
    if (typeof params.protocolVersion !== "string") return invalid();
    return result({
      protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0],
      capabilities, serverInfo: SERVER,
    });
  }
  if (modern && method === "server/discover") {
    return result({ supportedVersions: VERSIONS, capabilities, ...noCache });
  }
  if (!modern && method === "ping") return result({});
  if (method === "tools/list") return result({ tools: append ? [PING, SUBMIT] : [PING], ...noCache });
  if (method !== "tools/call") return failure(id, -32601, "Method not found", modern ? 404 : 200);

  const { name, arguments: args = {} } = params;
  if (!isObject(args)) return invalid();
  const reply = (text, isError = false) => result({ content: [{ type: "text", text }], isError });
  if (name === PING.name) {
    if (Object.keys(args).length) return invalid();
    return reply("Sherlly MCP 已连接，检测编号：" + crypto.randomUUID());
  }
  if (name !== SUBMIT.name || !append) return failure(id, -32602, "Unknown tool");
  if (!validateItems(args)) return reply("整批未提交。请检查批次号、单行摘要、数量、重复项及敏感内容。", true);
  try {
    const saved = await submitBatch(args, append);
    if (!saved?.ok || saved.skipped) return reply("候选未保存。", true);
    return reply(saved.duplicate ? "该批次已处理，未重复写入。" : "已提交 " + args.items.length + " 条候选，待确认。");
  } catch {
    return reply("暂时无法确认保存结果，请使用原批次号重试。", true);
  }
}
