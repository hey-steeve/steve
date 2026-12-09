/** Server only. Runs the demo lab proposal through the journey runtime. */
import { ScriptedPracticeCaller } from "@steve/booking";
import { loadDemoPatientMemory, toSharedObservations } from "@steve/profile";
import { demoPractitioners } from "../../chat/demo-practitioners.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { demoSlot } from "../demo/demo-slot.ts";
import { scripted } from "../view-models/index.ts";

const observationId = "vitd-2025-09";

export async function propose(demo: DemoRuntime) {
  const memory = loadDemoPatientMemory();
  const report = memory.labReports.find((item) =>
    item.result.some(({ reference }) => reference === `Observation/${observationId}`),
  );
  if (report === undefined) return { kind: "unavailable" } as const;
  const observations = toSharedObservations(memory, report.id);
  const observation = observations.ok
    ? observations.value.find((item) => item.id === observationId && item.flag === "L")
    : undefined;
  if (observation === undefined) return { kind: "unavailable" } as const;

  const result = await demo.mutate((runtime) => runtime.propose(observation));
  if (result.kind !== "proposal") return { kind: "error" } as const;
  return scripted({ kind: "proposal" as const, proposalId: result.proposal.id, text: result.proposal.text });
}

export async function accept(demo: DemoRuntime, proposalId: unknown) {
  if (proposalId !== `proposal-${observationId}`) return { kind: "error" } as const;
  const [practitioner] = demoPractitioners;
  if (practitioner === undefined) return { kind: "unavailable" } as const;

  const { window, slot } = demoSlot(await demo.now(), { day: { kind: "tomorrow" }, part: "morning" });
  const candidate = {
    practitionerId: practitioner.rpps,
    displayName: `${practitioner.firstName} ${practitioner.lastName}`,
    specialty: practitioner.specialtyLabel,
  };
  const { line, postalCode, city } = practitioner.address;
  const address = `${line === undefined ? "" : `${line}, `}${postalCode} ${city}`;
  const caller = new ScriptedPracticeCaller([{
    practitionerId: candidate.practitionerId,
    steps: [{ kind: "confirmed", confirmationId: `DEMO-${proposalId}`, slot }],
  }]);

  const result = await demo.mutate((runtime) => runtime.acceptProposal({
    proposalId,
    request: { requestId: proposalId, requestedWindow: window },
    candidates: [candidate],
    caller,
    location: { kind: "physical", address },
  }));
  if (result.kind !== "accepted" || result.calendar !== "registered" || result.booking.kind !== "confirmed") {
    return { kind: "error" } as const;
  }
  const [notification] = result.notifications;
  if (notification === undefined) return { kind: "error" } as const;
  return scripted({
    kind: "confirmed" as const,
    appointmentId: notification.appointmentId,
    startsAt: result.booking.slot.startsAt,
    endsAt: result.booking.slot.endsAt,
    practitionerName: result.booking.practitioner.displayName,
  });
}
