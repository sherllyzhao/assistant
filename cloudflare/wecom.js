import { cbc } from "@noble/ciphers/aes.js";

// Protocol: https://developer.work.weixin.qq.com/document/path/90968
export const MAX_WECOM_CALLBACK_BYTES = 64 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function invalidMessage() {
  return Object.assign(new Error("企业微信回调格式无效"), { status: 400 });
}

function base64Bytes(value) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) throw invalidMessage();
  try {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    throw invalidMessage();
  }
}

function constantTimeEqual(left, right) {
  let difference = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function decodeXmlText(value) {
  if (value.startsWith("<![CDATA[") && value.endsWith("]]>")) return value.slice(9, -3);
  if (value.includes("<")) throw invalidMessage();
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|lt|gt|quot|apos|amp);/gi, (_, entity) => {
    const entities = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
    if (Object.hasOwn(entities, entity)) return entities[entity];
    const codePoint = entity[1]?.toLowerCase() === "x"
      ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    if (!Number.isInteger(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) throw invalidMessage();
    return String.fromCodePoint(codePoint);
  });
}

// Text callbacks use flat XML; DTDs and external entities are never expanded.
function parseFields(xml) {
  if (encoder.encode(xml).byteLength > MAX_WECOM_CALLBACK_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw invalidMessage();
  }
  const root = xml.match(/^\s*(?:<\?xml[^?]*\?>\s*)?<xml>\s*([\s\S]*?)\s*<\/xml>\s*$/);
  if (!root) throw invalidMessage();
  const fields = Object.create(null);
  const pattern = /\s*<([A-Za-z][A-Za-z0-9_]*)>\s*(<!\[CDATA\[[\s\S]*?\]\]>|[^<]*)\s*<\/\1>\s*/gy;
  let position = 0;
  while (position < root[1].length) {
    pattern.lastIndex = position;
    const match = pattern.exec(root[1]);
    if (!match || Object.hasOwn(fields, match[1])) throw invalidMessage();
    fields[match[1]] = decodeXmlText(match[2]);
    position = pattern.lastIndex;
  }
  return fields;
}

export async function readWeComBody(request) {
  if (Number(request.headers.get("Content-Length")) > MAX_WECOM_CALLBACK_BYTES) {
    throw Object.assign(new Error("企业微信回调内容超过限制"), { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) throw invalidMessage();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_WECOM_CALLBACK_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error("企业微信回调内容超过限制"), { status: 413 });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(byteLength);
    let position = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, position);
      position += chunk.byteLength;
    }
    return decoder.decode(bytes);
  } finally {
    reader.releaseLock();
  }
}

export function getWeComParameters(url) {
  for (const field of ["timestamp", "nonce", "msg_signature"]) {
    if (url.searchParams.getAll(field).length !== 1) throw invalidMessage();
  }
  const timestamp = url.searchParams.get("timestamp");
  const nonce = url.searchParams.get("nonce");
  const signature = url.searchParams.get("msg_signature");
  if (!/^\d{1,12}$/.test(timestamp) || !nonce || nonce.length > 128 || !/^[a-f0-9]{40}$/.test(signature)) {
    throw Object.assign(new Error("企业微信回调签名无效"), { status: 403 });
  }
  if (Math.abs(Date.now() - Number(timestamp) * 1000) > 10 * 60 * 1000) {
    throw Object.assign(new Error("企业微信回调已过期"), { status: 403 });
  }
  return { timestamp, nonce, signature };
}

export async function verifyWeComSignature(token, timestamp, nonce, encrypted, signature) {
  const parts = [token, timestamp, nonce, encrypted].map(String).sort();
  const digest = await crypto.subtle.digest("SHA-1", encoder.encode(parts.join("")));
  const expected = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(expected, signature);
}

export async function decryptWeComMessage(encrypted, encodingAesKey, expectedCorpId) {
  try {
    if (!/^[A-Za-z0-9+/]{43}$/.test(encodingAesKey)) throw invalidMessage();
    const key = base64Bytes(encodingAesKey + "=");
    const ciphertext = base64Bytes(encrypted);
    if (!ciphertext.byteLength || ciphertext.byteLength % 32) throw invalidMessage();

    // The library's default is 16-byte PKCS#7; WeCom specifies 32-byte PKCS#7.
    const padded = cbc(key, key.slice(0, 16), { disablePadding: true }).decrypt(ciphertext);
    const padding = padded[padded.length - 1];
    if (padding < 1 || padding > 32 || padded.slice(-padding).some((byte) => byte !== padding)) {
      throw invalidMessage();
    }
    const plaintext = padded.slice(0, -padding);
    if (plaintext.length < 20) throw invalidMessage();
    const length = new DataView(plaintext.buffer, plaintext.byteOffset + 16, 4).getUint32(0);
    if (length > plaintext.length - 20) throw invalidMessage();
    const corpId = decoder.decode(plaintext.slice(20 + length));
    if (!constantTimeEqual(corpId, expectedCorpId)) throw invalidMessage();
    return decoder.decode(plaintext.slice(20, 20 + length));
  } catch {
    throw invalidMessage();
  }
}

export function parseWeComXml(xml) {
  const fields = parseFields(xml);
  return {
    toUserName: fields.ToUserName || "",
    fromUserName: fields.FromUserName || "",
    createTime: fields.CreateTime || "",
    msgType: fields.MsgType || "",
    content: (fields.Content || "").trim(),
    messageId: fields.MsgId || "",
    agentId: fields.AgentID || "",
  };
}

export function readWeComEnvelope(xml) {
  const fields = parseFields(xml);
  if (!fields.Encrypt) throw invalidMessage();
  return { encrypted: fields.Encrypt, corpId: fields.ToUserName || "", agentId: fields.AgentID || "" };
}

