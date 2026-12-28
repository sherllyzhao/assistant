import { describe, expect, it } from "vitest";
import { getStatusMeta, isActiveTask } from "./domain.js";

describe("pending acceptance task status", () => {
  it("is exposed with the expected label", () => {
    expect(getStatusMeta("pending_acceptance")).toEqual({ value: "pending_acceptance", label: "待验收" });
  });

  it("remains active for reminders and overdue checks", () => {
    expect(isActiveTask({ status: "pending_acceptance" })).toBe(true);
  });
});
