import { describe, expect, it } from "vitest";
import { evolution } from "@steve/health";
import { allowedSources } from "@steve/insights";

describe("workspace wiring", () => {
  it("resolves @steve/health and @steve/insights from the app", () => {
    expect(evolution).toBeDefined();
    expect(allowedSources).toBeDefined();
  });
});
