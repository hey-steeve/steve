import { describe, expect, it } from "vitest";

import { copyValidCandidate, copyValidRequest, isValidWindow } from "./validation.ts";

function window(startsAt: string) {
  return { startsAt, endsAt: "2100-12-31T23:00:00Z" };
}

describe("isValidWindow calendar dates (BC-89)", () => {
  it.each([
    ["30 Feb", "2026-02-30T09:30:00Z"],
    ["31 Apr", "2026-04-31T09:30:00Z"],
    ["31 Jun", "2026-06-31T09:30:00Z"],
    ["31 Sep", "2026-09-31T09:30:00Z"],
    ["31 Nov", "2026-11-31T09:30:00Z"],
    ["29 Feb 2025", "2025-02-29T09:30:00Z"],
    ["29 Feb 2100", "2100-02-29T09:30:00Z"],
  ])("rejects %s", (_name, startsAt) => {
    expect(isValidWindow(window(startsAt))).toBe(false);
    expect(isValidWindow({ startsAt: "2000-01-01T00:00:00Z", endsAt: startsAt })).toBe(false);
  });

  it.each([
    ["29 Feb 2028", "2028-02-29T09:30:00Z"],
    ["29 Feb 2000", "2000-02-29T09:30:00Z"],
    ["31 Jan", "2026-01-31T09:30:00Z"],
    ["30 Apr", "2026-04-30T09:30:00+02:00"],
  ])("accepts %s", (_name, startsAt) => {
    expect(isValidWindow(window(startsAt))).toBe(true);
  });

  it("rejects a calendar-invalid requested window through copyValidRequest", () => {
    expect(() =>
      copyValidRequest({ requestId: "r", requestedWindow: window("2026-02-30T09:30:00Z") }),
    ).toThrow("Invalid requested appointment window");
  });

  it("copies the values it validated when a getter changes later", () => {
    let reads = 0;
    const changing = {
      get startsAt() {
        reads += 1;
        return reads === 1 ? "2026-12-01T09:00:00Z" : "garbage";
      },
      endsAt: "2026-12-01T10:00:00Z",
    };
    expect(copyValidRequest({ requestId: "r", requestedWindow: changing }).requestedWindow).toEqual({
      startsAt: "2026-12-01T09:00:00Z",
      endsAt: "2026-12-01T10:00:00Z",
    });
  });

  it("reads requestId once and keeps the validated value", () => {
    let reads = 0;
    const changing = {
      get requestId() {
        reads += 1;
        return reads === 1 ? "r" : "";
      },
      requestedWindow: window("2026-12-01T09:00:00Z"),
    };
    expect(copyValidRequest(changing).requestId).toBe("r");
    expect(reads).toBe(1);
  });
});

describe("copyValidCandidate specialty", () => {
  const base = { practitionerId: "p1", displayName: "Dr Synthetic" };

  it("keeps a specialty and omits the key otherwise", () => {
    expect(copyValidCandidate({ ...base, specialty: "Ophtalmologie" })).toEqual({ ...base, specialty: "Ophtalmologie" });
    expect(Object.keys(copyValidCandidate(base))).toEqual(["practitionerId", "displayName"]);
  });

  it.each([
    ["Ophtalmologie", "Ophtalmologie"],
    [undefined, undefined],
  ])("reads specialty once and keeps the validated value (%s)", (first, kept) => {
    let reads = 0;
    const changing = { ...base };
    Object.defineProperty(changing, "specialty", {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? first : "";
      },
    });
    const copy = copyValidCandidate(changing);
    expect(reads).toBe(1);
    expect(copy.specialty).toBe(kept);
    expect("specialty" in copy).toBe(kept !== undefined);
  });

  it("rejects an empty specialty", () => {
    expect(() => copyValidCandidate({ ...base, specialty: " " })).toThrow(TypeError);
  });
});
