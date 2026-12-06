import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { createDemoRuntime } from "../demo/demo-runtime.ts";
import { demoAppointments } from "../demo/demo-seeds.ts";
import { demoTagRequired } from "../view-models/index.ts";
import { readRemindersView } from "./reminders-read.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "reminders-read-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const make = () => createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: new Date(demoStartIso) }) });
const [first] = demoAppointments;
if (first === undefined) throw new Error("no seed");

async function view(demo: ReturnType<typeof make>) {
  const result = await readRemindersView(demo);
  if (result.status !== "ok") throw new Error("view failed");
  return result;
}

it("lists one scripted item per appointment with notifications, matching the runtime", async () => {
  const demo = make();
  const { items, now } = await view(demo);
  const listed = await demo.read((rt) => rt.notifications.list());
  if (!listed.ok) throw new Error("list failed");
  expect(Date.parse(now)).toBe(Date.parse(demoStartIso));
  expect(items.map((item) => item.appointmentId)).toEqual(demoAppointments.map((item) => item.id));
  for (const item of items) {
    expect(item.source).toBe("scripted");
    expect(demoTagRequired(item)).toBe(true);
    expect(item.followUp).toBe("upcoming");
    const own = listed.value.filter((entry) => entry.appointmentId === item.appointmentId);
    expect(item.reminder?.notificationId).toBe(own.find((entry) => entry.kind === "reminder-before")?.id);
    expect(item.doneQuestion?.notificationId).toBe(own.find((entry) => entry.kind === "done-question")?.id);
  }
});

it("moves from scheduled to sent, awaiting-answer, then done, and keeps done on a fresh runtime", async () => {
  const demo = make();
  const before = await view(demo);
  const item = before.items[0];
  if (item?.reminder === undefined || item.doneQuestion === undefined) throw new Error("no notifications");
  expect(item.reminder.status).toBe("scheduled");

  await demo.setTime(new Date(item.reminder.dueAt));
  await demo.mutate((rt) => rt.notifications.dispatchDue());
  expect((await view(demo)).items[0]?.reminder?.status).toBe("sent");

  await demo.setTime(new Date(item.endsAt));
  await demo.mutate((rt) => rt.notifications.dispatchDue());
  expect((await view(demo)).items[0]?.followUp).toBe("awaiting-answer");

  const answered = await demo.mutate((rt) => rt.notifications.answer({ notificationId: item.doneQuestion?.notificationId ?? "", value: "done" }));
  expect(answered.ok).toBe(true);
  const done = (await view(demo)).items[0];
  expect(done?.followUp).toBe("done");
  expect(done?.doneQuestion).toMatchObject({ state: "answered", answer: "done" });

  await demo.close();
  expect((await view(make())).items[0]?.followUp).toBe("done");
});

it("derives each item's follow-up from its own notifications only", async () => {
  const demo = make();
  const [one] = (await view(demo)).items;
  if (one?.doneQuestion === undefined) throw new Error("no question");
  await demo.setTime(new Date(one.endsAt));
  await demo.mutate((rt) => rt.notifications.dispatchDue());
  const answered = await demo.mutate((rt) => rt.notifications.answer({ notificationId: one.doneQuestion?.notificationId ?? "", value: "done" }));
  expect(answered.ok).toBe(true);
  const { items } = await view(demo);
  expect(items.map((item) => [item.appointmentId, item.followUp])).toEqual([
    ["demo-apt-1", "done"],
    ["demo-apt-2", "upcoming"],
    ["demo-apt-3", "upcoming"],
  ]);
});

it("does not list an agenda appointment that has no notifications", async () => {
  const demo = make();
  const registered = await demo.mutate((rt) =>
    rt.agenda.register({
      ...first,
      id: "synthetic-no-notifications",
      confirmation: { status: "confirmed", reference: "DEMO-9999" },
      startsAt: "2026-12-20T10:00:00.000Z",
      endsAt: "2026-12-20T10:30:00.000Z",
    }),
  );
  expect(registered).toMatchObject({ status: "success" });
  const { items } = await view(demo);
  expect(items.map((item) => item.appointmentId)).toEqual(demoAppointments.map((item) => item.id));
});
