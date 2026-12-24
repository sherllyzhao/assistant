const HTML_ENTITIES = new Map([
  ["amp", "&"], ["apos", "'"], ["gt", ">"], ["lt", "<"], ["nbsp", " "], ["quot", '"'],
]);

function decodeEntity(match, entity) {
  if (!entity.startsWith("#")) return HTML_ENTITIES.get(entity.toLowerCase()) ?? match;
  const hex = entity[1].toLowerCase() === "x";
  const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
}

function htmlToClipboardText(html) {
  // Windows CF_HTML may include context before and after the selected fragment.
  const fragment = html.match(/<!--StartFragment\s*-->([\s\S]*?)<!--EndFragment\s*-->/i)?.[1] ?? html;
  return fragment
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|script|style|template|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/<\/?([a-z][\w:-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi, (_, tag) => {
      if (/^(br|div|li|p|tr|h[1-6]|blockquote|section|pre|hr)$/i.test(tag)) return "\n";
      return /^(td|th)$/i.test(tag) ? " " : "";
    })
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const RTF_METADATA = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "generator", "header", "footer", "pict", "object",
  "listtable", "listoverridetable", "fldinst", "themedata", "xmlnstbl", "datastore", "filetbl",
]);
const RTF_CHARS = new Map([
  ["par", "\n"], ["line", "\n"], ["row", "\n"], ["cell", "\t"], ["tab", "\t"],
  ["emdash", "—"], ["endash", "–"], ["bullet", "•"], ["~", " "], ["{", "{"], ["}", "}"], ["\\", "\\"],
]);
const RTF_ENCODINGS = new Map([[936, "gbk"], [950, "big5"], [932, "shift_jis"], [949, "euc-kr"], [65001, "utf-8"]]);

function rtfToClipboardText(rtf) {
  const source = rtf.trim();
  if (!/^\{\\rtf\d+\b/i.test(source)) return "";

  // Tokenize groups, control words, consecutive escaped bytes, symbols and plain runs.
  const tokens = /[{}]|\\([a-z]+)(-?\d+)? ?|(?:\\'[\da-f]{2})+|\\(.)|[^{}\\\r\n]+/gi;
  const stack = [];
  let state = { skip: false, uc: 1, encoding: "windows-1252", hidden: false };
  let fallback = 0;
  let output = "";
  let match;
  while ((match = tokens.exec(source))) {
    const [token, word, argument, symbol] = match;
    if (token === "{" || token === "}") {
      fallback = 0;
      if (token === "{") {
        stack.push(state);
        state = { ...state };
      } else {
        if (!stack.length) return "";
        state = stack.pop();
        if (!stack.length) return output.trim();
      }
      continue;
    }

    const control = word?.toLowerCase() ?? symbol;
    const number = Number(argument);
    if (control === "bin") {
      if (!Number.isSafeInteger(number) || number < 0) return "";
      tokens.lastIndex += number;
    } else if (state.skip || control === "*" || RTF_METADATA.has(control)) {
      state.skip = true;
    } else if (control === "v") {
      state.hidden = number !== 0;
    } else if (state.hidden) {
      continue;
    } else if (control === "ansicpg") {
      state.encoding = RTF_ENCODINGS.get(number) ?? `windows-${number}`;
    } else if (control === "uc" && number >= 0) {
      state.uc = number;
    } else if (control === "u" && Number.isInteger(number)) {
      // RTF uses signed UTF-16 units followed by \ucN legacy fallback bytes.
      output += String.fromCharCode(number);
      fallback = state.uc;
    } else if (token.startsWith("\\'")) {
      const bytes = Buffer.from(token.replace(/\\'/g, ""), "hex");
      if (bytes.length > fallback) {
        output += new TextDecoder(state.encoding, { fatal: true }).decode(bytes.subarray(fallback));
      }
      fallback = Math.max(0, fallback - bytes.length);
    } else if (control) {
      if (fallback) fallback -= 1;
      else output += RTF_CHARS.get(control) ?? "";
    } else {
      output += token.slice(fallback);
      fallback = Math.max(0, fallback - token.length);
    }
  }
  return "";
}

function readClipboardText(clipboard) {
  for (const [method, convert] of [["readText", String], ["readHTML", htmlToClipboardText], ["readRTF", rtfToClipboardText]]) {
    try {
      const value = (clipboard[method]() || "").replace(/\0/g, "").trim();
      if (!value) continue;
      const text = convert(value);
      if (text.replace(/[\u200b\ufeff]/g, "").trim()) return text;
    } catch {
      // A missing or unreadable format must not block other formats or image capture.
    }
  }
  return "";
}

module.exports = { readClipboardText };
