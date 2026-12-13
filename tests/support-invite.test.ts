import { describe, expect, it, vi } from "vitest";
import { consumeSupportInvite, markSupportInvite } from "../app/lib/support-invite";

describe("completion support eligibility", () => {
  it("requires the immediate navigation token and consumes it once", () => {
    const token = markSupportInvite("attempt-a");
    expect(consumeSupportInvite("attempt-a", token)).toBe(true);
    expect(consumeSupportInvite("attempt-a", token)).toBe(false);
  });

  it("discards eligibility when results are opened without the navigation token", () => {
    const token = markSupportInvite("attempt-b");
    expect(consumeSupportInvite("attempt-b", undefined)).toBe(false);
    expect(consumeSupportInvite("attempt-b", token)).toBe(false);
  });

  it("cannot apply another attempt's token", () => {
    const token = markSupportInvite("attempt-c");
    expect(consumeSupportInvite("attempt-d", token)).toBe(false);
  });

  it("does not survive a document reload", async () => {
    const token = markSupportInvite("attempt-e");
    vi.resetModules();
    const reloaded = await import("../app/lib/support-invite");
    expect(reloaded.consumeSupportInvite("attempt-e", token)).toBe(false);
    consumeSupportInvite("attempt-e", undefined);
  });
});
