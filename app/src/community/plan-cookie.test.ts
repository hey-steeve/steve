import { describe, expect, it } from "vitest";
import { PLAN_COOKIE, parsePlan, planFromCookieHeader } from "./plan-cookie.ts";

describe("plan cookie", () => {
  it("parsePlan table", () => {
    for (const [value, plan] of [[undefined, "alan"], ["", "alan"], ["garbage", "alan"], ["FREE", "alan"], ["free", "free"], ["alan", "alan"]] as const) {
      expect(parsePlan(value)).toBe(plan);
    }
  });
  it("planFromCookieHeader table", () => {
    for (const [header, plan] of [
      ["", "alan"],
      ["other=1", "alan"],
      [`${PLAN_COOKIE}=free`, "free"],
      [`a=b; ${PLAN_COOKIE}=free; c=d`, "free"],
      [`${PLAN_COOKIE}=nope`, "alan"],
      [`x${PLAN_COOKIE}=free`, "alan"],
    ] as const) {
      expect(planFromCookieHeader(header)).toBe(plan);
    }
  });
});
