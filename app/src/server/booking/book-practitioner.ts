/** Server only. Books the practitioner picked by RPPS: gate, resolve, scripted call, persist. */
import { agendaLimits } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import type { ScriptedPracticeStep } from "@steve/booking";
import type { Plan } from "../../community/plan-cookie.ts";
import type { BookPractitionerResult } from "../../journey/booking-results.ts";
import { parisDay } from "../agenda/agenda-read.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { resolvePractitionerSelection } from "./practitioners.ts";
import type { BookingDirectoryDeps } from "./practitioners.ts";

export const bookingScenarios = ["confirmed", "refused", "unavailable", "failure"] as const;
type Scenario = (typeof bookingScenarios)[number];

export type BookSelectedOutcome =
  | BookPractitionerResult
  | { readonly kind: "locked"; readonly feature: "booking-call" }
  | { readonly kind: "invalid" }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly reason: "rate-limited" | "unavailable" };

export type BookSelectedDeps = {
  readonly demo: DemoRuntime;
  readonly plan: Plan;
  readonly directory?: BookingDirectoryDeps;
};

const KEYS = new Set(["practitioner", "scenario"]);

function parseInput(input: unknown): { rpps: string; scenario: Scenario } | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  if (Reflect.ownKeys(input).some((key) => typeof key !== "string" || !KEYS.has(key))) return undefined;
  const rpps: unknown = Reflect.get(input, "practitioner");
  const scenario: unknown = Object.hasOwn(input, "scenario") ? Reflect.get(input, "scenario") : "confirmed";
  const known = bookingScenarios.find((item) => item === scenario);
  return typeof rpps === "string" && known !== undefined ? { rpps, scenario: known } : undefined;
}

/** Tomorrow in Europe/Paris: 10:00 to 10:30 slot inside a 09:00 to 12:00 window. */
function tomorrowSlot(now: Date) {
  const [y = 0, m = 1, d = 1] = parisDay(now).split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  // longOffset gives "GMT+01:00" or "GMT+02:00" for Paris.
  const zone = new Intl.DateTimeFormat("en", { timeZone: "Europe/Paris", timeZoneName: "longOffset" })
    .formatToParts(new Date(`${day}T12:00:00Z`))
    .find((part) => part.type === "timeZoneName")?.value;
  const offset = zone?.replace("GMT", "") ?? "+01:00";
  const at = (time: string) => `${day}T${time}${offset}`;
  return { day, window: { startsAt: at("09:00:00"), endsAt: at("12:00:00") }, slot: { startsAt: at("10:00:00"), endsAt: at("10:30:00") } };
}

function steps(scenario: Scenario, confirmationId: string, slot: { startsAt: string; endsAt: string }): ScriptedPracticeStep[] {
  return scenario === "confirmed" ? [{ kind: "confirmed", confirmationId, slot }] : [{ kind: scenario }];
}

export async function bookSelectedPractitioner(input: unknown, deps: BookSelectedDeps): Promise<BookSelectedOutcome> {
  // Premium gate first, at the destination: no call, no log, no write for a free plan.
  if (deps.plan === "free") return { kind: "locked", feature: "booking-call" };
  const parsed = parseInput(input);
  if (parsed === undefined) return { kind: "invalid" };
  const selection = await resolvePractitionerSelection(parsed.rpps, deps.directory);
  if (selection.kind !== "selected") return selection;
  const { practitioner } = selection;

  try {
    const now = await deps.demo.now();
    const { day, window, slot } = tomorrowSlot(now);
    const requestId = `${practitioner.rpps}-${day.replaceAll("-", "")}T1000`;
    const label = practitioner.specialtyLabel;
    const specialtyFits = label.trim().length > 0 && label.trim().length <= agendaLimits.specialtyLength;
    const candidate = {
      practitionerId: practitioner.rpps,
      displayName: `${practitioner.firstName} ${practitioner.lastName}`,
      ...(specialtyFits ? { specialty: label.trim() } : {}),
    };
    const caller = new ScriptedPracticeCaller([{ practitionerId: practitioner.rpps, steps: steps(parsed.scenario, `DEMO-${requestId}`, slot) }]);
    const { line, postalCode, city } = practitioner.address;
    const address = `${line === undefined ? "" : `${line}, `}${postalCode} ${city}`;
    return await deps.demo.mutate((runtime) =>
      runtime.bookPractitioner({ requestId, requestedWindow: window, practitioner: candidate, caller, location: { kind: "physical", address } }),
    );
  } catch {
    return { kind: "failure", reason: "booking-failed" };
  }
}
