/** Server only. Synthetic seeds for the demo runtime (persona: Peter Parker). */
import { join } from "node:path";
import type { AppointmentInput } from "@steve/agenda";
import { writeJsonAtomic } from "../persistence/atomic-json.ts";
import { planFollowUp } from "../../journey/follow-up.ts";
import type { JourneyRuntime } from "../../journey/runtime.ts";
import { demoStartIso } from "./demo-clock.ts";
import { readStrictJson } from "./demo-files.ts";

export const demoPersona = { firstName: "Peter", lastName: "Parker" } as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SEED_REMINDER_MINUTES_BEFORE = 60;

function appointment(
  id: string,
  reference: string,
  practitioner: string,
  specialty: string,
  address: string,
  offsetMs: number,
  durationMs: number,
): AppointmentInput {
  const start = new Date(demoStartIso).getTime() + offsetMs;
  return Object.freeze({
    id,
    confirmation: Object.freeze({ status: "confirmed", reference }),
    practitioner: Object.freeze({ name: practitioner, specialty }),
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + durationMs).toISOString(),
    location: Object.freeze({ kind: "physical", address }),
  });
}

/** Later the same week, then the next week. */
export const demoAppointments: readonly AppointmentInput[] = Object.freeze([
  appointment("demo-apt-1", "DEMO-0001", "Dr Synthetic Alpha", "Médecine générale", "1 Synthetic Street, 75011 Paris", 2 * DAY_MS + 2 * HOUR_MS, HOUR_MS / 2),
  appointment("demo-apt-2", "DEMO-0002", "Dr Synthetic Beta", "Dermatologie et vénéréologie", "2 Synthetic Avenue, 75012 Paris", 6 * DAY_MS + 6 * HOUR_MS, HOUR_MS / 2),
  appointment("demo-apt-3", "DEMO-0003", "Dr Synthetic Gamma", "Ophtalmologie", "3 Synthetic Square, 75013 Paris", 7 * DAY_MS + 3 * HOUR_MS, HOUR_MS),
]);

const markerName = "demo-seed.json";

function markerExists(path: string): boolean {
  return readStrictJson(path, ["version"], "demo seed: corrupt marker") !== undefined;
}

/** Idempotent. Call inside the demo runtime queue: the runtime agenda is the only writer. */
export async function seedDemoState(runtime: JourneyRuntime, dataDir: string, now: () => Date): Promise<void> {
  const markerPath = join(dataDir, markerName);
  if (markerExists(markerPath)) return;
  const earliest = Math.min(...demoAppointments.map((seed) => Date.parse(seed.startsAt))) - SEED_REMINDER_MINUTES_BEFORE * 60_000;
  if (now().getTime() >= earliest) throw new Error("demo seed: clock past seed reminders");
  for (const seed of demoAppointments) {
    const registered = runtime.agenda.register(seed);
    if (registered.status === "error" && registered.error.kind !== "already-exists") {
      throw new Error("demo seed: register failed");
    }
    const planned = await planFollowUp(
      { appointmentId: seed.id, minutesBefore: SEED_REMINDER_MINUTES_BEFORE },
      runtime.notifications,
    );
    if (!planned.ok && planned.error.code !== "DUPLICATE_REMINDER") {
      throw new Error("demo seed: reminder failed");
    }
  }
  writeJsonAtomic(markerPath, { version: 1 });
}
