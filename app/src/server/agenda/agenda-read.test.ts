import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppointmentInput } from "@steve/agenda";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { createDemoRuntime } from "../demo/demo-runtime.ts";
import { demoAppointments } from "../demo/demo-seeds.ts";
import { demoTagRequired } from "../view-models/index.ts";
import { exportAppointmentIcs, parisDay, readAgendaView, reminderStatus } from "./agenda-read.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agenda-read-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const make = () => createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: new Date(demoStartIso) }) });
const [first, second, third] = demoAppointments;
if (first === undefined || second === undefined || third === undefined) throw new Error("no seed");

describe("readAgendaView", () => {
  it("lists the seeded appointments in order, all scripted", async () => {
    const view = await readAgendaView(make());
    expect(view.appointments.map((item) => item.id)).toEqual(demoAppointments.map((item) => item.id));
    expect(view.appointments.map((item) => item.practitionerName)).toEqual(["Dr Synthetic Alpha", "Dr Synthetic Beta", "Dr Synthetic Gamma"]);
    expect(view.appointments[0]).toMatchObject({ startsAt: first.startsAt, endsAt: first.endsAt, location: { kind: "physical", address: "1 Synthetic Street, 75011 Paris" } });
    for (const item of view.appointments) {
      expect(item.source).toBe("scripted");
      expect(demoTagRequired(item)).toBe(true);
    }
  });

  it("exposes the seeded specialty labels", async () => {
    const view = await readAgendaView(make());
    expect(view.appointments.map((item) => item.specialty)).toEqual(["Médecine générale", "Dermatologie et vénéréologie", "Ophtalmologie"]);
  });

  it("has no specialty key for an appointment stored without one", async () => {
    const runtime = make();
    await runtime.ready;
    await runtime.mutate((r) => r.agenda.register({ ...first, id: "demo-apt-none", practitioner: { name: "Dr Synthetic Delta" } }));
    const view = await readAgendaView(runtime);
    const entry = view.appointments.find((item) => item.id === "demo-apt-none");
    expect(entry).toBeDefined();
    expect(entry !== undefined && "specialty" in entry).toBe(false);
  });

  it("carries a scripted calendar sync status", async () => {
    const { calendarSync } = await readAgendaView(make());
    expect(calendarSync).toMatchObject({ source: "scripted", state: "not-connected" });
    expect(demoTagRequired(calendarSync)).toBe(true);
  });

  it("maps the follow-up reminders to scheduled text reminders", async () => {
    const view = await readAgendaView(make());
    expect(view.reminders.map((item) => item.appointmentId).sort()).toEqual(demoAppointments.map((item) => item.id).sort());
    for (const reminder of view.reminders) {
      expect(reminder).toMatchObject({ channel: "sms", status: "scheduled" });
      const seed = demoAppointments.find((item) => item.id === reminder.appointmentId);
      expect(Date.parse(reminder.remindAt)).toBe(Date.parse(seed?.startsAt ?? "") - 3_600_000);
    }
  });

  it("keeps every reminder after the follow-ups are sent, as sent", async () => {
    const demo = make();
    await demo.ready;
    await demo.setTime(new Date(Date.parse(third.startsAt) + 3_600_000 * 24));
    await demo.mutate(async (runtime) => {
      await runtime.notifications.dispatchDue();
    });
    const view = await readAgendaView(demo);
    expect(view.reminders).toHaveLength(demoAppointments.length);
    expect(view.reminders.map((item) => item.status)).toEqual(view.reminders.map(() => "sent"));
  });

  it("maps every reminder state to a status", () => {
    expect(reminderStatus({ status: "pending" })).toBe("scheduled");
    expect(reminderStatus({ status: "sent", sentAt: "2026-12-01T10:00:00Z" })).toBe("sent");
  });

  it("parisDay is the Paris day, not the UTC day", () => {
    expect(parisDay(new Date("2026-12-05T23:30:00Z"))).toBe("2026-12-06");
  });

  it("a fresh read after a booking shows it, an earlier snapshot does not", async () => {
    const demo = make();
    const before = await readAgendaView(demo);
    const added: AppointmentInput = { ...first, id: "demo-apt-new", confirmation: { status: "confirmed", reference: "DEMO-NEW" }, practitioner: { name: "Dr Synthetic New" } };
    await demo.mutate((runtime) => {
      const registered = runtime.agenda.register(added);
      if (registered.status !== "success") throw new Error("register failed");
    });
    const after = await readAgendaView(demo);
    expect(before.appointments.map((item) => item.id)).not.toContain("demo-apt-new");
    expect(after.appointments.map((item) => item.id)).toContain("demo-apt-new");
    expect(after.appointments.find((item) => item.id === "demo-apt-new")?.source).toBe("scripted");
  });

  it("starts on the Paris day of the first appointment at or after now", async () => {
    const view = await readAgendaView(make());
    expect(view.initialDay).toBe("2026-12-04");
  });

  it("skips past appointments, and uses today when none is left", async () => {
    const demo = make();
    await demo.ready;
    await demo.setTime(new Date(Date.parse(second.startsAt) - 1000));
    expect((await readAgendaView(demo)).initialDay).toBe("2026-12-08");
    await demo.setTime(new Date(Date.parse(third.startsAt) + 3_600_000 * 24));
    expect((await readAgendaView(demo)).initialDay).toBe("2026-12-10");
  });

  it("uses the Paris day, not the UTC day, near midnight", async () => {
    const demo = make();
    await demo.ready;
    await demo.mutate((runtime) => {
      runtime.agenda.register({ ...first, id: "demo-apt-late", confirmation: { status: "confirmed", reference: "DEMO-LATE" }, startsAt: "2026-12-03T23:30:00Z", endsAt: "2026-12-04T00:00:00Z" });
    });
    await demo.setTime(new Date("2026-12-03T22:00:00Z"));
    expect((await readAgendaView(demo)).initialDay).toBe("2026-12-04");
  });
});

describe("exportAppointmentIcs", () => {
  it("returns a calendar with the practitioner for a seeded id", async () => {
    const result = await exportAppointmentIcs(make(), first.id);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.ics).toContain("BEGIN:VCALENDAR");
    expect(result.ics).toContain("Dr Synthetic Alpha");
  });

  it("returns not-found for an unknown id", async () => {
    expect(await exportAppointmentIcs(make(), "demo-apt-unknown")).toEqual({ status: "not-found" });
  });
});

describe("agenda reads and the demo queue", () => {
  const added: AppointmentInput = { ...first, id: "demo-apt-queued", confirmation: { status: "confirmed", reference: "DEMO-QUEUED" }, practitioner: { name: "Dr Synthetic Queued" } };
  const register = (demo: ReturnType<typeof make>) =>
    demo.mutate((runtime) => {
      const registered = runtime.agenda.register(added);
      if (registered.status !== "success") throw new Error("register failed");
    });

  it("a view requested right after an unawaited booking contains it", async () => {
    const demo = make();
    const booking = register(demo);
    const view = await readAgendaView(demo);
    await booking;
    expect(view.appointments.map((item) => item.id)).toContain("demo-apt-queued");
  });

  it("an export requested right after an unawaited booking finds it", async () => {
    const demo = make();
    const booking = register(demo);
    const result = await exportAppointmentIcs(demo, "demo-apt-queued");
    await booking;
    expect(result.status).toBe("ok");
  });

  it("rejects both reads from inside a queued task, then still serves reads", async () => {
    const demo = make();
    await expect(demo.read(() => readAgendaView(demo))).rejects.toThrow("demo runtime: re-entrant call");
    await expect(demo.read(() => exportAppointmentIcs(demo, first.id))).rejects.toThrow("demo runtime: re-entrant call");
    const view = await readAgendaView(demo);
    expect(view.appointments.map((item) => item.id)).toEqual(demoAppointments.map((item) => item.id));
  });
});
