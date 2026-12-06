import { describe, expect, it } from "vitest";
import type { ValidateEmailConfirmationResult } from "../../journey/email-confirmation.ts";
import { maxConfirmationIdLength, outcomeFromIgnore, outcomeFromValidate, parseConfirmationId } from "./outcome.ts";

const planned: Extract<ValidateEmailConfirmationResult, { status: "validated" }>["notifications"] = [];

describe("parseConfirmationId", () => {
  it.each([undefined, null, 1, {}, [], "", "x".repeat(maxConfirmationIdLength + 1)])("refuses %j", (id) => {
    expect(parseConfirmationId(id)).toBeUndefined();
  });
  it("accepts a bounded string", () => {
    expect(parseConfirmationId("demo-mail-confirmation-1")).toBe("demo-mail-confirmation-1");
    expect(parseConfirmationId("x".repeat(maxConfirmationIdLength))).toHaveLength(maxConfirmationIdLength);
  });
});

describe("outcome mapping", () => {
  it("maps every validate status", () => {
    expect(outcomeFromValidate({ status: "validated", appointmentId: "a", calendar: "existing", notifications: planned })).toEqual({ status: "validated", appointmentId: "a" });
    expect(outcomeFromValidate({ status: "already-validated", appointmentId: "a" })).toEqual({ status: "validated", appointmentId: "a" });
    expect(outcomeFromValidate({ status: "pending", reason: "time-mismatch" })).toEqual({ status: "still-pending", reason: "time-mismatch" });
    expect(outcomeFromValidate({ status: "ignored" })).toEqual({ status: "ignored" });
    expect(outcomeFromValidate({ status: "unknown" })).toEqual({ status: "gone" });
    expect(outcomeFromValidate({ status: "error", reason: "secret detail" })).toEqual({ status: "error" });
  });
  it("maps every ignore status", () => {
    expect(outcomeFromIgnore({ status: "ignored" })).toEqual({ status: "ignored" });
    expect(outcomeFromIgnore({ status: "already-ignored" })).toEqual({ status: "ignored" });
    expect(outcomeFromIgnore({ status: "already-validated", appointmentId: "a" })).toEqual({ status: "validated", appointmentId: "a" });
    expect(outcomeFromIgnore({ status: "unknown" })).toEqual({ status: "gone" });
    expect(outcomeFromIgnore({ status: "error", reason: "store-failed" })).toEqual({ status: "error" });
  });
});
