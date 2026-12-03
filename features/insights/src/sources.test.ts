import { describe, expect, it } from "vitest";
import { allowedSources, explainerByCode } from "./sources.ts";
import type { Claim } from "./sources.ts";

describe("allowedSources", () => {
  it("gives every external source an https URL", () => {
    const external = allowedSources.filter((s) => s.kind === "external");
    expect(external.length).toBe(6);
    for (const s of external) {
      expect(new URL(s.url).protocol).toBe("https:");
      expect(s.title).not.toBe("");
      expect(s.publisher).not.toBe("");
    }
  });

  it("has unique ids", () => {
    const ids = allowedSources.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has the lab report as the only source without a URL", () => {
    const noUrl = allowedSources.filter((s) => s.kind !== "external");
    expect(noUrl.map((s) => s.id)).toEqual(["lab-report"]);
  });

  it("points every explainer code at an allowed source", () => {
    const ids: readonly string[] = allowedSources.map((s) => s.id);
    for (const id of Object.values(explainerByCode)) {
      expect(ids).toContain(id);
    }
  });
});

describe("Claim type", () => {
  it("does not compile without a source", () => {
    // @ts-expect-error an empty sources list is not a Provenance
    const empty: Claim = { text: "x", sources: [] };
    // @ts-expect-error an unknown source id is not a SourceId
    const unknown: Claim = { text: "x", sources: ["blog"] };
    // @ts-expect-error sources is required
    const missing: Claim = { text: "x" };
    expect([empty, unknown, missing]).toHaveLength(3);
  });
});
