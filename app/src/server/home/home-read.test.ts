import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { JourneyRuntime } from "../../journey/runtime.ts";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { buildDemoMail } from "../demo/demo-mail.ts";
import { createDemoRuntime } from "../demo/demo-runtime.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { demoAppointments } from "../demo/demo-seeds.ts";
import { readHomeView, parisWeek } from "./home-read.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "home-read-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const make = (dataDir = dir) => {
  const clock = createDemoClock({ start: new Date(demoStartIso) });
  return createDemoRuntime({ dataDir, clock, ...buildDemoMail(() => clock.now(), dataDir) });
};
const [first] = demoAppointments;
if (first === undefined) throw new Error("no seed");

/** Same queue as the real demo, but each task sees the runtime with some members replaced. */
const override = (demo: DemoRuntime, patch: Partial<JourneyRuntime>): DemoRuntime => ({
  ...demo,
  read: (task) => demo.read((runtime) => task({ ...runtime, ...patch })),
});
const doc = (documentId: string) => ({ documentId, fileName: `${documentId}.pdf`, mimeType: "application/pdf", sizeBytes: 10, storedAt: "2026-12-01T08:00:00.000Z", sourceId: `src-${documentId}` });
const boom = () => Promise.reject(new Error("boom"));

describe("readHomeView on the seeded demo", () => {
  it("counts the week, finds the next scripted appointment, counts documents and inbox", async () => {
    const home = await readHomeView(make());
    expect(home.today).toBe("2026-12-02");
    expect(home.week).toEqual({ status: "ok", count: 1 });
    expect(home.next.status).toBe("ok");
    if (home.next.status === "ok") expect(home.next.appointment).toMatchObject({ id: first.id, source: "scripted" });
    expect(home.documents).toEqual({ status: "ok", count: 0 });
    expect(home.inbox).toEqual({ status: "ok", count: 0 });
  });

  it("today is the Paris day, not the UTC day", async () => {
    const demo = make();
    await demo.ready;
    await demo.setTime(new Date("2026-12-02T23:30:00Z"));
    expect((await readHomeView(demo)).today).toBe("2026-12-03");
  });

  it("a past appointment is not next, and next is null when none is left", async () => {
    const demo = make();
    await demo.ready;
    await demo.setTime(new Date(Date.parse(first.startsAt) + 1000));
    const home = await readHomeView(demo);
    expect(home.next.status === "ok" && home.next.appointment?.id).not.toBe(first.id);
    await demo.setTime(new Date("2026-12-31T10:00:00Z"));
    expect((await readHomeView(demo)).next).toEqual({ status: "ok", appointment: null });
  });

  it("counts a pending confirmation, not an ignored or a validated one", async () => {
    const demo = make();
    await demo.ready;
    const confirmation = { reference: "DEMO-REF", startsAt: "2026-12-08T09:00:00Z", endsAt: "2026-12-08T09:30:00Z", practitionerName: "Dr Synthetic Demo" };
    const records = [
      { id: "m-pending-1", confirmation, status: "pending", pendingReason: "missing-location" },
      { id: "m-pending-2", confirmation, status: "pending", pendingReason: "missing-location" },
      { id: "m-ignored", confirmation, status: "ignored" },
      { id: "m-validated", confirmation, status: "validated", appointmentId: "demo-apt-1" },
    ];
    writeFileSync(join(dir, "pending-confirmations.json"), JSON.stringify(records));
    expect((await readHomeView(demo)).inbox).toEqual({ status: "ok", count: 2 });
  });

  it("counts received documents from the vault list", async () => {
    const demo = override(make(), {
      receivedDocuments: () => Promise.resolve({ status: "ok", items: [doc("a"), doc("b")] }),
    });
    expect((await readHomeView(demo)).documents).toEqual({ status: "ok", count: 2 });
  });
});

describe("week boundaries (Europe/Paris)", () => {
  const cases: readonly { name: string; now: string; inside: readonly string[]; outside: readonly string[] }[] = [
    {
      name: "winter week",
      now: "2027-01-06T10:00:00Z",
      inside: ["2027-01-03T23:00:00Z", "2027-01-10T22:59:00Z"],
      outside: ["2027-01-03T22:59:00Z", "2027-01-10T23:00:00Z"],
    },
    {
      name: "week of the spring DST change",
      now: "2027-03-24T10:00:00Z",
      inside: ["2027-03-21T23:00:00Z", "2027-03-28T21:59:00Z"],
      outside: ["2027-03-21T22:59:00Z", "2027-03-28T22:00:00Z"],
    },
    {
      name: "week of the autumn DST change",
      now: "2027-10-27T10:00:00Z",
      inside: ["2027-10-24T22:00:00Z", "2027-10-31T22:59:00Z"],
      outside: ["2027-10-24T21:59:00Z", "2027-10-31T23:00:00Z"],
    },
  ];
  const countWith = async (now: string, startsAt: string): Promise<unknown> => {
    const own = mkdtempSync(join(tmpdir(), "home-edge-"));
    onTestFinished(() => rmSync(own, { recursive: true, force: true }));
    const demo = make(own);
    await demo.ready;
    await demo.setTime(new Date(now));
    await demo.mutate((runtime) => {
      const registered = runtime.agenda.register({
        ...first,
        id: "demo-apt-edge",
        confirmation: { status: "confirmed", reference: "DEMO-EDGE" },
        startsAt,
        endsAt: new Date(Date.parse(startsAt) + 1_800_000).toISOString(),
      });
      if (registered.status !== "success") throw new Error("register failed");
    });
    return (await readHomeView(demo)).week;
  };
  for (const item of cases) {
    it(item.name, async () => {
      for (const startsAt of item.inside) expect([startsAt, await countWith(item.now, startsAt)]).toEqual([startsAt, { status: "ok", count: 1 }]);
      for (const startsAt of item.outside) expect([startsAt, await countWith(item.now, startsAt)]).toEqual([startsAt, { status: "ok", count: 0 }]);
    });
  }

  it("parisWeek runs Monday to Sunday", () => {
    expect(parisWeek("2027-01-06")).toEqual({ monday: "2027-01-04", sunday: "2027-01-10" });
    expect(parisWeek("2027-01-10")).toEqual({ monday: "2027-01-04", sunday: "2027-01-10" });
    expect(parisWeek("2027-01-04")).toEqual({ monday: "2027-01-04", sunday: "2027-01-10" });
  });
});

describe("sections fail on their own", () => {
  const okEmpty = { status: "ok", count: 0 };

  it("a failing agenda read leaves documents and inbox", async () => {
    const demo = override(make(), { agenda: { ...(await runtimeAgenda(make())), list: () => { throw new Error("boom"); } } });
    const home = await readHomeView(demo);
    expect(home.week).toEqual({ status: "error" });
    expect(home.next).toEqual({ status: "error" });
    expect(home.documents).toEqual(okEmpty);
    expect(home.inbox).toEqual(okEmpty);
  });

  it("a receivedDocuments error status, or a throw, only fails documents", async () => {
    for (const receivedDocuments of [() => Promise.resolve({ status: "error", reason: "vault-failure" } as const), boom]) {
      const home = await readHomeView(override(make(), { receivedDocuments }));
      expect(home.documents).toEqual({ status: "error" });
      expect(home.week).toEqual({ status: "ok", count: 1 });
      expect(home.next.status).toBe("ok");
      expect(home.inbox).toEqual(okEmpty);
    }
  });

  it("a pending throw only fails inbox", async () => {
    const home = await readHomeView(override(make(), { pendingConfirmations: boom }));
    expect(home.inbox).toEqual({ status: "error" });
    expect(home.week).toEqual({ status: "ok", count: 1 });
    expect(home.documents).toEqual(okEmpty);
  });

  it("throws when the demo clock fails", async () => {
    const demo: DemoRuntime = { ...make(), now: boom };
    await expect(readHomeView(demo)).rejects.toThrow("boom");
  });
});

const runtimeAgenda = (demo: DemoRuntime) => demo.read((runtime) => runtime.agenda);
