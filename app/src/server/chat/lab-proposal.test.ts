import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { demoPractitioners } from "../../chat/demo-practitioners.ts";
import { proposalText } from "../../journey/runtime.ts";
import { readAgendaView } from "../agenda/agenda-read.ts";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { createDemoRuntime, type DemoRuntime } from "../demo/demo-runtime.ts";
import { readRemindersView } from "../reminders/reminders-read.ts";
import { accept, propose } from "./lab-proposal.ts";

const proposalId = "proposal-vitd-2025-09";
const startsAt = "2026-12-03T10:00:00+01:00";
const endsAt = "2026-12-03T10:30:00+01:00";
const practitionerName = "Camille Lunéval";

let demo: DemoRuntime;
beforeEach(() => {
  const dataDir = mkdtempSync(join(tmpdir(), "lab-proposal-"));
  demo = createDemoRuntime({ dataDir, clock: createDemoClock({ start: new Date(demoStartIso) }) });
});
afterEach(async () => {
  await demo.close();
  rmSync(demo.dataDir, { recursive: true, force: true });
});

it("proposes the demo observation, then books the first practitioner through proposal acceptance", async () => {
  const result = await propose(demo);
  expect(result).toEqual({ kind: "proposal", proposalId, text: proposalText, source: "scripted" });
  if (result.kind !== "proposal") throw new Error("Missing proposal");
  expect(result.text).toBe("A result is outside its reference range. Book a check-up?");
  expect(result.text).not.toMatch(/\b(?:15|3114|112)\b/);

  const booked = await accept(demo, result.proposalId);
  expect(booked).toEqual({
    kind: "confirmed", appointmentId: `booking-${proposalId}`, startsAt, endsAt, practitionerName, source: "scripted",
  });
  const entries = await demo.read((runtime) => runtime.actionLog.read());
  expect(entries.filter((entry) => entry.action === "proposal")).toEqual([
    expect.objectContaining({ actor: { kind: "steve" }, subject: { kind: "proposal", id: proposalId }, outcome: { status: "success", detail: "proposed" } }),
    expect.objectContaining({ actor: { kind: "user" }, subject: { kind: "proposal", id: proposalId }, outcome: { status: "success", detail: "accepted" } }),
  ]);
  expect(entries.filter((entry) => entry.subject.kind === "call")).toEqual([
    expect.objectContaining({ actor: { kind: "partner", partnerId: demoPractitioners[0]?.rpps, simulated: true } }),
  ]);
});

it("shows the same newly booked appointment in the Agenda and Reminders reads", async () => {
  const proposal = await propose(demo);
  if (proposal.kind !== "proposal") throw new Error("Missing proposal");
  const booked = await accept(demo, proposal.proposalId);
  if (booked.kind !== "confirmed") throw new Error("Missing booking");

  const { appointmentId } = booked;
  const [agenda, reminders] = await Promise.all([readAgendaView(demo), readRemindersView(demo)]);
  expect(agenda.appointments.find(({ id }) => id === appointmentId)).toMatchObject({
    practitionerName, startsAt, endsAt,
    location: { kind: "physical", address: "1 rue des Nuages Mauves, 75011 Paris" },
  });
  expect(agenda.reminders.find((item) => item.appointmentId === appointmentId)).toMatchObject({
    channel: "sms", status: "scheduled",
  });
  if (reminders.status !== "ok") throw new Error("Reminders read failed");
  expect(reminders.items.find((item) => item.appointmentId === appointmentId)).toMatchObject({
    practitionerName, startsAt, endsAt, reminder: { channel: "sms", status: "scheduled" },
  });
});

it("rejects a different proposal id without booking an appointment", async () => {
  expect(await propose(demo)).toMatchObject({ kind: "proposal", proposalId });
  const other = await demo.mutate((runtime) => runtime.propose({
    id: "another-observation", code: "synthetic-code", value: 9, unit: "u",
    referenceRange: { low: 2, high: 5 }, flag: "H", effectiveAt: "2026-11-30T08:00:00.000Z",
  }));
  if (other.kind !== "proposal") throw new Error("Missing other proposal");
  const before = await readAgendaView(demo);
  expect(await accept(demo, other.proposal.id)).toEqual({ kind: "error" });
  expect(await readAgendaView(demo)).toEqual(before);
  const entries = await demo.read((runtime) => runtime.actionLog.read());
  expect(entries.filter((entry) => entry.subject.kind === "call")).toEqual([]);
});

it("rejects a second acceptance without booking again", async () => {
  expect(await propose(demo)).toMatchObject({ kind: "proposal", proposalId });
  expect(await accept(demo, proposalId)).toMatchObject({ kind: "confirmed" });
  const before = await readAgendaView(demo);
  expect(await accept(demo, proposalId)).toEqual({ kind: "error" });
  expect(await readAgendaView(demo)).toEqual(before);
  const entries = await demo.read((runtime) => runtime.actionLog.read());
  expect(entries.filter((entry) => entry.subject.kind === "call")).toHaveLength(1);
});
