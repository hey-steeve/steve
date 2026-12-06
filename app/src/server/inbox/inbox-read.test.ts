import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { buildDemoMail, findScriptedMail } from "../demo/demo-mail.ts";
import { createDemoRuntime, type DemoRuntime } from "../demo/demo-runtime.ts";
import { createScriptedMailIntake } from "../mail-intake/scripted-mail-intake.ts";
import { readAgendaView } from "../agenda/agenda-read.ts";
import { demoTagRequired } from "../view-models/index.ts";
import { readHomeView } from "../home/home-read.ts";
import { readInboxView } from "./inbox-read.ts";

let dir: string;
const open: DemoRuntime[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inbox-read-"));
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((demo) => demo.close()));
  rmSync(dir, { recursive: true, force: true });
});

const make = () => {
  const clock = createDemoClock({ start: new Date(demoStartIso) });
  const demo = createDemoRuntime({ dataDir: dir, clock, ...buildDemoMail(() => clock.now(), dir) });
  open.push(demo);
  return demo;
};

async function receive(demo: DemoRuntime, ...mailIds: string[]) {
  const intake = createScriptedMailIntake({ demo, dataDir: dir });
  for (const mailId of mailIds) {
    const message = findScriptedMail(mailId);
    if (message === undefined) throw new Error(`no mail ${mailId}`);
    expect((await intake.receive(message)).status).toBe("processed");
  }
}

function pendingOf(view: Awaited<ReturnType<typeof readInboxView>>) {
  if (view.pending.status !== "ok") throw new Error("pending is not ok");
  return view.pending;
}

describe("readInboxView", () => {
  it("matches the home badge count", async () => {
    const demo = make();
    await receive(demo, "demo-mail-confirmation-1", "demo-mail-confirmation-2");
    const home = await readHomeView(demo);
    expect(home.inbox).toEqual({ status: "ok", count: pendingOf(await readInboxView(demo)).count });
    expect(pendingOf(await readInboxView(demo)).count).toBeGreaterThan(0);
  });

  it("is empty without mail", async () => {
    const view = await readInboxView(make());
    expect(view.pending).toEqual({ status: "ok", count: 0, items: [] });
    expect(view.received).toEqual({ status: "ok", items: [] });
  });

  it("count is the shared pending count and every item is scripted", async () => {
    const demo = make();
    await receive(demo, "demo-mail-confirmation-1", "demo-mail-confirmation-2");
    const view = await readInboxView(demo);
    const shared = await demo.read((runtime) => runtime.pendingConfirmations());
    const pending = pendingOf(view);
    expect(pending.count).toBe(shared.count);
    expect(pending.items.map((item) => item.id)).toEqual(shared.items.map((item) => item.id));
    for (const item of pending.items) {
      expect(item.source).toBe("scripted");
      expect(demoTagRequired(item)).toBe(true);
    }
  });

  it("ignore twice: gone, and still gone after a fresh runtime on the same dir", async () => {
    const demo = make();
    await receive(demo, "demo-mail-confirmation-1");
    const first = await demo.mutate((runtime) => runtime.ignoreEmailConfirmation("demo-mail-confirmation-1"));
    const second = await demo.mutate((runtime) => runtime.ignoreEmailConfirmation("demo-mail-confirmation-1"));
    expect([first.status, second.status]).toEqual(["ignored", "already-ignored"]);
    expect(pendingOf(await readInboxView(demo))).toMatchObject({ count: 0, items: [] });
    await demo.close();
    expect(pendingOf(await readInboxView(make()))).toMatchObject({ count: 0, items: [] });
  });

  it("a matching confirmation is validated into the Agenda and leaves pending", async () => {
    const demo = make();
    await receive(demo, "demo-mail-confirmation-3");
    expect(pendingOf(await readInboxView(demo)).count).toBe(1);
    const result = await demo.mutate((runtime) => runtime.validateEmailConfirmation("demo-mail-confirmation-3"));
    expect(result).toMatchObject({ status: "validated", appointmentId: "demo-apt-1" });
    expect(pendingOf(await readInboxView(demo))).toMatchObject({ count: 0, items: [] });
    const agenda = await readAgendaView(demo);
    expect(agenda.appointments.map((item) => item.id)).toContain("demo-apt-1");
  });

  it("a non-matching confirmation keeps its reason", async () => {
    const demo = make();
    await receive(demo, "demo-mail-confirmation-1");
    const result = await demo.mutate((runtime) => runtime.validateEmailConfirmation("demo-mail-confirmation-1"));
    expect(result).toEqual({ status: "pending", reason: "missing-location" });
    const [item] = pendingOf(await readInboxView(demo)).items;
    expect(item).toMatchObject({ id: "demo-mail-confirmation-1", reason: "missing-location", practitionerName: "Dr Synthetic Demo" });
    expect(item?.linked).toBeUndefined();
  });

  it("each half fails alone", async () => {
    const demo = make();
    const broken: DemoRuntime = {
      ...demo,
      read: (task) => demo.read((runtime) => task({ ...runtime, receivedDocuments: async () => ({ status: "error", reason: "vault-failure" }) })),
    };
    const view = await readInboxView(broken);
    expect(view.received).toEqual({ status: "error" });
    expect(view.pending.status).toBe("ok");
    const down: DemoRuntime = { ...demo, read: () => Promise.reject(new Error("down")) };
    expect(await readInboxView(down)).toEqual({ pending: { status: "error" }, received: { status: "error" } });
  });
});
