import { describe, expect, it, vi } from "vitest";
import { demoPractitioners } from "../../chat/demo-practitioners";
import { runPractitionerSearch } from "../../app/chat/search-practitioners";
import { resolvePractitionerSelection, searchBookingPractitioners } from "./practitioners";

function bundle(rpps: string, specialty = "SM54") {
  return {
    resourceType: "Bundle",
    entry: [
      {
        resource: {
          resourceType: "PractitionerRole",
          id: "r1",
          practitioner: { reference: "Practitioner/p1" },
          organization: { reference: "Organization/o1" },
          specialty: [{ coding: [{ code: specialty, display: "Label" }] }],
        },
      },
      {
        resource: {
          resourceType: "Practitioner",
          id: "p1",
          identifier: [{ system: "urn:oid:1.2.250.1.71.4.2.1", value: rpps }],
          name: [{ family: "Durand", given: ["Camille"] }],
        },
      },
      {
        resource: {
          resourceType: "Organization",
          id: "o1",
          address: [{ line: ["1 rue X"], postalCode: "75011", city: "Paris" }],
        },
      },
    ],
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const liveDeps = (fetch: typeof globalThis.fetch) => ({ apiKey: "key", fetch });
const demoDeps = { apiKey: undefined } as const;
const query = { specialty: "généraliste", postalCode: "75011" };

describe("searchBookingPractitioners", () => {
  it("tags live results as live", async () => {
    const fetch = vi.fn(async () => json(bundle("10000000001")));
    const out = await searchBookingPractitioners(query, liveDeps(fetch));
    expect(out.kind).toBe("results");
    if (out.kind === "results") expect(out.practitioners.map((p) => p.source)).toEqual(["live"]);
  });

  it("tags demo results as scripted", async () => {
    const out = await searchBookingPractitioners(query, demoDeps);
    expect(out.kind).toBe("results");
    if (out.kind === "results") {
      expect(out.practitioners.length).toBeGreaterThan(0);
      expect(out.practitioners.every((p) => p.source === "scripted")).toBe(true);
    }
  });

  it.each([
    [{ conventionnement: "secteur-2-optam" }, ["10000000002"]],
    [{ maxDistanceKm: "2" }, ["10000000001"]],
    [{ maxDistanceKm: "2", conventionnement: "secteur-2-optam" }, []],
    [{ maxDistanceKm: "5", conventionnement: "secteur-2-optam" }, ["10000000002"]],
  ] as const)("filters demo results by distance and sector (%j)", async (criteria, expected) => {
    const out = await searchBookingPractitioners({ ...query, ...criteria }, demoDeps);
    if (expected.length === 0) {
      expect(out).toEqual({ kind: "empty" });
    } else {
      expect(out).toMatchObject({ kind: "results", practitioners: expected.map((rpps) => ({ rpps })) });
    }
  });

  it("returns empty when nobody matches", async () => {
    const fetch = vi.fn(async () => json({ resourceType: "Bundle" }));
    expect(await searchBookingPractitioners(query, liveDeps(fetch))).toEqual({ kind: "empty" });
  });

  it.each([
    ["missing", undefined],
    ["4-digit postcode", { specialty: "généraliste", postalCode: "7501" }],
    ["unknown specialty", { specialty: "zzzz-unknown", postalCode: "75011" }],
    ["non-object", "75011"],
    ["empty specialty", { specialty: " ", postalCode: "75011" }],
  ])("returns invalid without fetching: %s", async (_name, input) => {
    const fetch = vi.fn();
    expect(await searchBookingPractitioners(input, liveDeps(fetch))).toEqual({ kind: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["429", () => json({}, 429), "rate-limited"],
    ["500", () => json({}, 500), "unavailable"],
    ["malformed", () => new Response("not json"), "unavailable"],
    ["network", () => Promise.reject(new Error("down")), "unavailable"],
  ] as const)("maps %s to an error state", async (_name, respond, reason) => {
    const fetch = vi.fn(async () => respond());
    expect(await searchBookingPractitioners(query, liveDeps(fetch))).toEqual({ kind: "error", reason });
  });

  it("maps a timeout to unavailable", async () => {
    const fetch: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    vi.useFakeTimers();
    const pending = searchBookingPractitioners(query, liveDeps(fetch));
    await vi.advanceTimersByTimeAsync(6000);
    expect(await pending).toEqual({ kind: "error", reason: "unavailable" });
    vi.useRealTimers();
  });
});

describe("resolvePractitionerSelection", () => {
  it("selects a live exact match", async () => {
    const fetch = vi.fn(async () => json(bundle("10000000001")));
    const out = await resolvePractitionerSelection("10000000001", liveDeps(fetch));
    expect(out.kind === "selected" && out.practitioner.source).toBe("live");
  });

  it("returns not-found when live returns another rpps", async () => {
    const fetch = vi.fn(async () => json(bundle("10000000002")));
    expect(await resolvePractitionerSelection("10000000001", liveDeps(fetch))).toEqual({ kind: "not-found" });
  });

  it.each(["", "123", "1000000000a", " 10000000001", 10000000001, undefined])(
    "returns not-found without fetching for %j",
    async (rpps) => {
      const fetch = vi.fn();
      expect(await resolvePractitionerSelection(rpps, liveDeps(fetch))).toEqual({ kind: "not-found" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("selects a known demo rpps as scripted", async () => {
    const first = demoPractitioners[1];
    const out = await resolvePractitionerSelection(first?.rpps, demoDeps);
    expect(out.kind === "selected" && out.practitioner.source).toBe("scripted");
    expect(out.kind === "selected" && out.practitioner.rpps).toBe(first?.rpps);
  });

  it.each([["généraliste", "75011"], ["dermatologue", "75011"], ["ophtalmologue", "75018"], ["pédiatre", "75012"], ["dentiste", "75011"]])(
    "resolves every chat demo search result for %s in %s",
    async (specialty, postalCode) => {
      vi.stubEnv("ESANTE_API_KEY", "");
      vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network call"))));
      try {
        const found = await runPractitionerSearch({ specialty, postalCode });
        expect(found.kind).toBe("found");
        const list = found.kind === "found" ? found.practitioners : [];
        expect(list.length).toBeGreaterThan(0);
        for (const item of list) {
          const out = await resolvePractitionerSelection(item.rpps, demoDeps);
          expect(out.kind).toBe("selected");
        }
      } finally {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
      }
    },
  );

  it("never falls back to the first demo practitioner", async () => {
    const out = await resolvePractitionerSelection("10000000099", demoDeps);
    expect(out).toEqual({ kind: "not-found" });
  });

  it.each([
    ["429", 429, "rate-limited"],
    ["500", 500, "unavailable"],
  ] as const)("maps live %s to an error", async (_name, status, reason) => {
    const fetch = vi.fn(async () => json({}, status));
    expect(await resolvePractitionerSelection("10000000001", liveDeps(fetch))).toEqual({ kind: "error", reason });
  });
});
