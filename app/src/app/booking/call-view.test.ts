import { expect, it } from "vitest";
import { createTranslator } from "../../i18n";
import { provenanceOf } from "../../server/view-models/provenance";
import { callView, type CallState } from "./call-view";
import { parseScenario } from "./scenario";

const t = createTranslator("en");
const done = (outcome: Extract<CallState, { kind: "done" }>["outcome"]): CallState => ({ kind: "done", outcome });
const view = (state: CallState) => callView(state, t, "en", "Camille Lunéval", "/booking");
const confirmed = {
  kind: "confirmed", appointmentId: "a1", practitionerId: "1", practitionerName: "Camille Lunéval",
  startsAt: "2026-12-08T10:00:00+01:00", endsAt: "2026-12-08T10:30:00+01:00", reminder: "planned",
} as const;

it("pending shows scripted progress rows with the practitioner and no links", () => {
  const result = view({ kind: "pending" });
  expect(result.items.map((item) => item.title)).toEqual(["Steve calls the practice", "Steve asks for a slot"]);
  expect(result.items[0]?.detail).toBe("Camille Lunéval");
  expect(result.items.every((item) => item.source === "scripted")).toBe(true);
  expect(result.links).toEqual([]);
});

it("confirmed links to the agenda week and formats the slot in Paris time", () => {
  const result = view(done(confirmed));
  expect(result.title).toBe("Appointment confirmed");
  expect(result.description).toContain("10:00");
  expect(result.links[0]).toMatchObject({ href: "/agenda?week=2026-12-08", primary: true });
  expect(result.items.map((item) => item.id)).toEqual(["placed", "slot", "agenda", "reminder"]);
  expect(result.items.at(-1)?.outcome).toEqual({ status: "success", label: "Reminder planned" });
  expect(view(done({ ...confirmed, reminder: "failed" })).items.at(-1)?.outcome?.status).toBe("failure");
});

it.each([
  [{ kind: "refused" }, "The practice declined the request", true],
  [{ kind: "unavailable" }, "No slot available", true],
  [{ kind: "failure", reason: "call-failed" }, "The booking did not go through", true],
  [{ kind: "failure", reason: "calendar-failed" }, "The booking did not go through", true],
  [{ kind: "invalid" }, "This booking request is not valid", false],
  [{ kind: "not-found" }, "Practitioner not found", false],
  [{ kind: "error", reason: "rate-limited" }, t("booking.error.rateLimited"), false],
] as const)("%j shows one message, a retry and the search link", (outcome, title, agenda) => {
  const result = view(done(outcome));
  expect(result.title).toBe(title);
  expect(JSON.stringify(result)).not.toContain("-failed");
  expect(result.retry).toBe(true);
  expect(result.links.some((link) => link.href === "/booking")).toBe(true);
  expect(result.links.some((link) => link.href === "/agenda")).toBe(agenda);
});

it.each(["refused", "unavailable", "failure"] as const)("%s is a scripted outcome tagged scripted", (kind) => {
  expect(view(done(kind === "failure" ? { kind, reason: "call-failed" } : { kind })).source).toBe("scripted");
});

it("confirmed repeats the date once and uses a numeric Paris day", () => {
  const result = view(done(confirmed));
  expect(result.links[0]?.href).toMatch(/^\/agenda\?week=\d{4}-\d{2}-\d{2}$/);
  expect(result.items.find((item) => item.id === "slot")?.detail).toBeUndefined();
  expect(result.items.every((item) => item.actor === t("app.name"))).toBe(true);
});

it("locked names the Alan plan, has no timeline and no retry", () => {
  const result = view(done({ kind: "locked", feature: "booking-call" }));
  expect(result.title).toContain("Alan");
  expect(result.items).toEqual([]);
  expect(result.retry).toBe(false);
});

it("mixes live directory data with scripted call rows", () => {
  const rows = view(done(confirmed)).items;
  expect(provenanceOf([{ source: "live" }, ...rows]).mixed).toBe(true);
  expect(provenanceOf(rows).mixed).toBe(false);
});

it.each([undefined, "bogus", ["refused"], ""])("falls back to confirmed for scenario %j", (value) => {
  expect(parseScenario(value)).toBe("confirmed");
  expect(parseScenario("unavailable")).toBe("unavailable");
});

it.each([
  ["2026-12-08T00:30:00+01:00", "2026-12-08"],
  ["2026-12-07T23:30:00Z", "2026-12-08"],
  ["2026-07-01T00:30:00+02:00", "2026-07-01"],
  ["2026-06-30T22:30:00Z", "2026-07-01"],
] as const)("confirmed at %s links to the Paris day %s", (startsAt, day) => {
  expect(view(done({ ...confirmed, startsAt })).links[0]?.href).toBe(`/agenda?week=${day}`);
});
