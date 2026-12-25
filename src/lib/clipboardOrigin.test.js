import { describe, expect, it } from "vitest";
import { createClipboardCandidates } from "./domain.js";

const ordinary = "帮我看看这个问题";
const task = "明天跟进合同";

describe("clipboard candidate source rules", () => {
  it.each(["wecom", "wechat"])("accepts ordinary lines and task lines from %s", (clipboardOrigin) => {
    const text = ` ${ordinary} \r\n\r\n${task}\n修改一下首页样式`;
    const { candidates } = createClipboardCandidates({ text, clipboardOrigin });
    expect(candidates.map((item) => item.text)).toEqual([ordinary, task, "修改一下首页样式"]);
    expect(candidates.every((item) => item.source === "剪贴板捕获")).toBe(true);
  });

  it.each(["other", "unknown", undefined, "wxwork-helper"])("requires keywords for %s", (clipboardOrigin) => {
    const { candidates } = createClipboardCandidates({ text: `${ordinary}\n${task}`, clipboardOrigin });
    expect(candidates.map((item) => item.text)).toEqual([task]);
  });

  it("filters sensitive lines before accepting chat and attaching an image", () => {
    const imageDataUrl = "data:image/png;base64,QQ==";
    const result = createClipboardCandidates({
      text: `密码：example-value\n${ordinary}\nToken: example-value`, clipboardOrigin: "wecom", imageDataUrl,
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].text).toBe(ordinary);
    expect(result.candidates[0].attachments[0].path).toBe(imageDataUrl);
    expect(result.vaultCandidates).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain("example-value");
  });

  it("keeps the 20-line limit for chat and ignores empty lines", () => {
    const text = Array.from({ length: 24 }, (_, i) => `${ordinary} ${i}`).join("\n");
    expect(createClipboardCandidates({ text, clipboardOrigin: "wechat" }).candidates).toHaveLength(20);
    expect(createClipboardCandidates({ text: "   \n  ", clipboardOrigin: "wecom" }).candidates).toEqual([]);
  });
});
