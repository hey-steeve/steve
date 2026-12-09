/** Server only. Books the practitioner picked by RPPS: gate, resolve, scripted call, persist. */
import { agendaLimits } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import type { ScriptedPracticeStep } from "@steve/booking";
import type { Plan } from "../../community/plan-cookie.ts";
import type { BookPractitionerResult } from "../../journey/booking-results.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { demoSlot } from "../demo/demo-slot.ts";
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
    const { day, window, slot } = demoSlot(now, { day: { kind: "tomorrow" }, part: "morning" });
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
