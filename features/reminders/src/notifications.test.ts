import { describe, expect, it } from "vitest";
import { parseNewActionLogEntry, parseNotification } from "@steve/shared";
import type { ActionLogWriter, NewActionLogEntry, Notification } from "@steve/shared";
import {
  InMemoryNotificationStorage,
  createNotificationService,
  reminderLimits,
} from "./index.ts";
import type { AgendaAppointment, NotificationStorage } from "./index.ts";

const START = "2026-11-28T10:00:00.000Z";
const END = "2026-11-28T10:30:00.000Z";
const REMIND = "2026-11-28T09:00:00.000Z";

function setup(options: {
  appointment?: () => AgendaAppointment | null;
  storage?: NotificationStorage;
  append?: ActionLogWriter["append"];
  start?: string;
} = {}) {
  let time = new Date(options.start ?? "2026-11-27T08:00:00.000Z");
  const logged: NewActionLogEntry[] = [];
  let present = true;
  const appointment = options.appointment ?? (() => ({ id: "apt_1", startAt: START, endAt: END }));
  const actionLog: ActionLogWriter = {
    append:
      options.append ??
      (async (entry) => {
        logged.push(entry);
        return { ok: true, value: { ...entry, id: "log", seq: logged.length } };
      }),
  };
  const storage = options.storage ?? new InMemoryNotificationStorage();
  const service = createNotificationService({
    agendaSource: { getAppointment: async (id) => (present && id === "apt_1" ? appointment() : null) },
    storage,
    actionLog,
    now: () => time,
  });
  return {
    service,
    storage,
    logged,
    setTime: (iso: string) => {
      time = new Date(iso);
    },
    removeAppointment: () => {
      present = false;
    },
  };
}

const plan = { appointmentId: "apt_1", minutesBefore: 60 };

async function ids(storage: NotificationStorage): Promise<string[]> {
  return (await storage.list()).map((item) => item.id);
}

describe("planForAppointment", () => {
  it("plans a reminder and a done-question with endAt", async () => {
    const { service } = setup();
    const result = await service.planForAppointment(plan);
    expect(result).toEqual({
      ok: true,
      value: [
        {
          id: "apt_1:reminder-before",
          appointmentId: "apt_1",
          kind: "reminder-before",
          dueAt: REMIND,
          text: `Reminder: your appointment starts at ${START}.`,
          state: { status: "pending" },
        },
        {
          id: "apt_1:done-question",
          appointmentId: "apt_1",
          kind: "done-question",
          dueAt: END,
          text: `Did your appointment of ${START} take place? Answer done or not done.`,
          state: { status: "pending" },
        },
      ],
    });
    if (result.ok) for (const item of result.value) expect(parseNotification(item).ok).toBe(true);
  });

  it("plans only the reminder without endAt", async () => {
    const { service, storage } = setup({ appointment: () => ({ id: "apt_1", startAt: START }) });
    expect((await service.planForAppointment(plan)).ok).toBe(true);
    expect(await ids(storage)).toEqual(["apt_1:reminder-before"]);
  });

  it.each([
    ["invalid", "tomorrow"],
    ["equal to start", START],
    ["before start", "2026-11-28T09:59:00.000Z"],
  ])("refuses an endAt that is %s", async (_name, endAt) => {
    const { service, storage } = setup({ appointment: () => ({ id: "apt_1", startAt: START, endAt }) });
    expect(await service.planForAppointment(plan)).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "endAt must be after startAt.", field: "endAt" },
    });
    expect(await ids(storage)).toEqual([]);
  });

  it("refuses a second plan and stores nothing new", async () => {
    const { service, storage } = setup();
    await service.planForAppointment(plan);
    const before = await storage.list();
    const again = await service.planForAppointment({ ...plan, minutesBefore: 30 });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("DUPLICATE_REMINDER");
    expect(await storage.list()).toEqual(before);
  });

  it("refuses the whole plan when only one id exists", async () => {
    const { service, storage } = setup();
    await storage.create({
      id: "apt_1:done-question",
      appointmentId: "apt_1",
      kind: "done-question",
      dueAt: END,
      text: "x",
      state: { status: "pending" },
    });
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("DUPLICATE_REMINDER");
    expect(await ids(storage)).toEqual(["apt_1:done-question"]);
  });

  it("refuses a plan when create reports a duplicate after the lookup", async () => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create: async () => "duplicate",
      get: async () => null,
      list: () => inner.list(),
      replace: (id, status, n) => inner.replace(id, status, n),
    };
    const { service } = setup({ storage });
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("DUPLICATE_REMINDER");
  });

  it("refuses a reminder time that is not in the future", async () => {
    const { service, storage } = setup({ start: REMIND });
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("INVALID_REMINDER_TIME");
    expect(await ids(storage)).toEqual([]);
  });

  it.each([0, -1, 1.5, reminderLimits.appointmentPlanMinutesBefore + 1, Number.NaN])(
    "refuses minutesBefore %s",
    async (minutesBefore) => {
      const { service, storage } = setup();
      const result = await service.planForAppointment({ appointmentId: "apt_1", minutesBefore });
      expect(result.ok === false && result.error.code).toBe("INVALID_INPUT");
      expect(await ids(storage)).toEqual([]);
    },
  );

  it("reports an unknown appointment", async () => {
    const { service } = setup();
    const result = await service.planForAppointment({ appointmentId: "nope", minutesBefore: 5 });
    expect(result.ok === false && result.error.code).toBe("APPOINTMENT_NOT_FOUND");
  });

  it("reports an invalid clock", async () => {
    const { service, setTime } = setup();
    setTime("not a date");
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("CLOCK_FAILURE");
  });

  it("reports a full storage and keeps what exists", async () => {
    const storage = new InMemoryNotificationStorage(1);
    const { service } = setup({ storage });
    await storage.create({
      id: "other:reminder-before",
      appointmentId: "other",
      kind: "reminder-before",
      dueAt: REMIND,
      text: "x",
      state: { status: "pending" },
    });
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("STORAGE_FULL");
    expect(await ids(storage)).toEqual(["other:reminder-before"]);
  });

  it("gives one consistent result for a getter-based appointment", async () => {
    let reads = 0;
    const { service, storage } = setup({
      appointment: () => ({
        id: "apt_1",
        get startAt() {
          reads += 1;
          return reads === 1 ? START : "2026-11-29T10:00:00.000Z";
        },
        get endAt() {
          reads += 1;
          return reads <= 3 ? END : "2026-11-29T10:30:00.000Z";
        },
      }),
    });
    const result = await service.planForAppointment(plan);
    if (result.ok) {
      expect(result.value.map((item) => item.dueAt)).toEqual([REMIND, END]);
      expect(result.value.every((item) => item.text.includes(START) || item.kind === "reminder-before")).toBe(true);
    }
    expect(reads).toBe(2);
    expect((await storage.list()).length).toBe(result.ok ? 2 : 0);
  });
});

describe("dispatchDue", () => {
  it("sends the reminder, then the question, with one log entry each", async () => {
    const { service, logged, setTime } = setup();
    await service.planForAppointment(plan);
    setTime("2026-11-28T08:59:59.999Z");
    expect(await service.dispatchDue()).toEqual({
      ok: true,
      value: { dispatchedAt: "2026-11-28T08:59:59.999Z", outcomes: [] },
    });
    setTime(REMIND);
    const first = await service.dispatchDue();
    expect(first).toEqual({
      ok: true,
      value: { dispatchedAt: REMIND, outcomes: [{ notificationId: "apt_1:reminder-before", outcome: "sent" }] },
    });
    expect(logged).toEqual([
      {
        actor: { kind: "steve" },
        action: "notification-sent",
        at: REMIND,
        subject: { kind: "notification", id: "apt_1:reminder-before" },
        outcome: { status: "success", detail: "kind=reminder-before" },
      },
    ]);
    expect(parseNewActionLogEntry(logged[0]).ok).toBe(true);
    const states = async () => {
      const listed = await service.list();
      return listed.ok ? listed.value.map((n) => n.state) : [];
    };
    setTime("2026-11-28T09:30:00.000Z");
    expect((await service.dispatchDue()).ok && logged.length).toBe(1);
    setTime(END);
    await service.dispatchDue();
    expect(logged.map((entry) => entry.outcome.detail)).toEqual(["kind=reminder-before", "kind=done-question"]);
    expect(await states()).toEqual([
      { status: "sent", sentAt: REMIND },
      { status: "sent", sentAt: END },
    ]);
    setTime("2026-11-29T00:00:00.000Z");
    const again = await service.dispatchDue();
    expect(again.ok && again.value.outcomes).toEqual([]);
    expect(logged.length).toBe(2);
  });

  it("leaves a notification pending when the appointment is gone", async () => {
    const { service, logged, setTime, removeAppointment } = setup();
    await service.planForAppointment(plan);
    removeAppointment();
    setTime(REMIND);
    const result = await service.dispatchDue();
    expect(result.ok && result.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "appointment-missing" },
    ]);
    expect(logged).toEqual([]);
    const listed = await service.list();
    expect(listed.ok && listed.value.map((n) => n.state.status)).toEqual(["pending", "pending"]);
  });

  it("skips on a state conflict and logs nothing", async () => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: async () => "state-conflict",
    };
    const { service, logged, setTime } = setup({ storage });
    await service.planForAppointment(plan);
    setTime(REMIND);
    const result = await service.dispatchDue();
    expect(result.ok && result.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "state-changed" },
    ]);
    expect(logged).toEqual([]);
  });

  it.each([
    ["returns ok false", async () => ({ ok: false as const, error: { kind: "full" as const } })],
    ["rejects", async () => Promise.reject(new Error("down"))],
  ])("puts the notification back when the log %s", async (_name, failing) => {
    let working = false;
    const logged: NewActionLogEntry[] = [];
    const { service, setTime } = setup({
      append: async (entry) => {
        if (!working) return failing();
        logged.push(entry);
        return { ok: true, value: { ...entry, id: "log", seq: 1 } };
      },
    });
    await service.planForAppointment(plan);
    setTime(REMIND);
    const first = await service.dispatchDue();
    expect(first.ok && first.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "failed", reason: "log-failed" },
    ]);
    const listed = await service.list();
    expect(listed.ok && listed.value[0]?.state).toEqual({ status: "pending" });
    working = true;
    setTime("2026-11-28T09:05:00.000Z");
    const second = await service.dispatchDue();
    expect(second.ok && second.value.outcomes).toEqual([{ notificationId: "apt_1:reminder-before", outcome: "sent" }]);
    expect(logged.length).toBe(1);
    expect(logged[0]?.at).toBe("2026-11-28T09:05:00.000Z");
  });

  it("reports a clock failure", async () => {
    const { service, setTime } = setup();
    setTime("garbage");
    const result = await service.dispatchDue();
    expect(result.ok === false && result.error.code).toBe("CLOCK_FAILURE");
  });
});

describe("InMemoryNotificationStorage", () => {
  const make = (id: string, dueAt: string): Notification => ({
    id,
    appointmentId: "a",
    kind: "reminder-before",
    dueAt,
    text: "t",
    state: { status: "pending" },
  });

  it("creates, refuses duplicates, caps and orders by dueAt then id", async () => {
    const storage = new InMemoryNotificationStorage(3);
    expect(await storage.create(make("b", "2026-01-02T00:00:00.000Z"))).toBe("created");
    expect(await storage.create(make("b", "2026-01-03T00:00:00.000Z"))).toBe("duplicate");
    expect(await storage.create(make("c", "2026-01-01T00:00:00.000Z"))).toBe("created");
    expect(await storage.create(make("a", "2026-01-02T00:00:00.000Z"))).toBe("created");
    expect(await storage.create(make("d", "2026-01-01T00:00:00.000Z"))).toBe("full");
    expect(await ids(storage)).toEqual(["c", "a", "b"]);
    expect(await storage.get("d")).toBeNull();
  });

  it("checks the state on replace", async () => {
    const storage = new InMemoryNotificationStorage();
    const item = make("a", "2026-01-01T00:00:00.000Z");
    await storage.create(item);
    const sent: Notification = { ...item, state: { status: "sent", sentAt: "2026-01-01T00:00:00.000Z" } };
    expect(await storage.replace("x", "pending", sent)).toBe("not-found");
    expect(await storage.replace("a", "sent", sent)).toBe("state-conflict");
    expect(await storage.replace("a", "pending", sent)).toBe("updated");
    expect(await storage.replace("a", "pending", sent)).toBe("state-conflict");
    expect(await storage.get("a")).toEqual(sent);
  });

  it("copies on write and read", async () => {
    const storage = new InMemoryNotificationStorage();
    const item = make("a", "2026-01-01T00:00:00.000Z");
    await storage.create(item);
    const copy = { ...item, text: "changed" };
    await storage.get("a").then((value) => value && Object.assign(value, { text: "mutated" }));
    expect((await storage.get("a"))?.text).toBe("t");
    expect(copy.text).toBe("changed");
    const mutable = make("m", "2026-01-01T00:00:00.000Z");
    await storage.create(mutable);
    Object.assign(mutable, { text: "after" });
    expect((await storage.get("m"))?.text).toBe("t");
    for (const entry of await storage.list()) Object.assign(entry, { text: "list" });
    expect((await storage.get("m"))?.text).toBe("t");
  });
});
