import { describe, expect, it } from "vitest";
import { parseNewActionLogEntry, parseNotification } from "@steve/shared";
import type { ActionLogAppendResult, ActionLogWriter, NewActionLogEntry, Notification } from "@steve/shared";
import {
  InMemoryNotificationStorage,
  createNotificationService,
  followUpState,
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
  onNow?: () => void;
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
    now: () => {
      options.onNow?.();
      return time;
    },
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

function anything(value: unknown): value is never {
  return value === value || value !== value;
}

function loose(value: unknown): never {
  if (anything(value)) return value;
  throw new Error("unreachable");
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

  it.each([
    ["unknown", async () => loose("unknown")],
    ["throws", async () => Promise.reject(new Error("down"))],
  ])("reports STORAGE_FAILURE when create %s", async (_name, create) => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create,
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: (id, status, n) => inner.replace(id, status, n),
    };
    const { service } = setup({ storage });
    const result = await service.planForAppointment(plan);
    expect(result.ok === false && result.error.code).toBe("STORAGE_FAILURE");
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

  describe("rescheduled appointment", () => {
    const MOVED = "2026-11-28T11:00:00.000Z";

    async function moved(at: string, endAt: string) {
      let startAt = START;
      const env = setup({ appointment: () => ({ id: "apt_1", startAt, endAt: END }) });
      await env.service.planForAppointment(plan);
      const before = await ids(env.storage);
      startAt = MOVED;
      env.setTime(at);
      return { env, before, back: () => (startAt = START), endAt };
    }

    it("skips a due reminder and a due question, leaving both pending", async () => {
      const { env } = await moved("2026-11-28T10:30:00.000Z", END);
      const result = await env.service.dispatchDue();
      expect(result.ok && result.value.outcomes).toEqual([
        { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "rescheduled" },
        { notificationId: "apt_1:done-question", outcome: "skipped", reason: "rescheduled" },
      ]);
      expect(env.logged).toEqual([]);
      const listed = await env.service.list();
      expect(listed.ok && listed.value.map((n) => n.state.status)).toEqual(["pending", "pending"]);
    });

    it("skips only the question when only it is due", async () => {
      const { env } = await moved(END, END);
      await env.storage.replace(
        "apt_1:reminder-before",
        "pending",
        { id: "apt_1:reminder-before", appointmentId: "apt_1", dueAt: REMIND, kind: "reminder-before", text: `Reminder: your appointment starts at ${START}.`, state: { status: "sent", sentAt: REMIND } },
      );
      const result = await env.service.dispatchDue();
      expect(result.ok && result.value.outcomes).toEqual([
        { notificationId: "apt_1:done-question", outcome: "skipped", reason: "rescheduled" },
      ]);
    });

    it("sends when startAt is unchanged or back to the original", async () => {
      const { env, back } = await moved(REMIND, END);
      const skipped = await env.service.dispatchDue();
      expect(skipped.ok && skipped.value.outcomes[0]?.outcome).toBe("skipped");
      back();
      const sent = await env.service.dispatchDue();
      expect(sent.ok && sent.value.outcomes).toEqual([
        { notificationId: "apt_1:reminder-before", outcome: "sent" },
      ]);
      expect(env.logged).toHaveLength(1);
    });
  });

  describe("validated snapshot, instants and endAt", () => {
    async function dueWith(
      planned: { startAt: string; endAt?: string },
      current: () => AgendaAppointment,
      at: string,
    ) {
      let live: () => AgendaAppointment = () => ({ id: "apt_1", ...planned });
      const env = setup({ appointment: () => live() });
      await env.service.planForAppointment(plan);
      live = current;
      env.setTime(at);
      const result = await env.service.dispatchDue();
      return { env, outcomes: result.ok ? result.value.outcomes : [] };
    }

    it("sends when the same instant is written with another offset or fraction", async () => {
      const { env, outcomes } = await dueWith(
        { startAt: "2026-11-28T11:00:00+01:00" },
        () => ({ id: "apt_1", startAt: "2026-11-28T10:00:00.000Z" }),
        REMIND,
      );
      expect(outcomes).toEqual([{ notificationId: "apt_1:reminder-before", outcome: "sent" }]);
      const listed = await env.service.list();
      expect(listed.ok && listed.value[0]?.text).toBe(
        "Reminder: your appointment starts at 2026-11-28T11:00:00+01:00.",
      );
    });

    it("skips a different instant as rescheduled", async () => {
      const { outcomes } = await dueWith(
        { startAt: "2026-11-28T11:00:00+01:00" },
        () => ({ id: "apt_1", startAt: "2026-11-28T10:00:01.000Z" }),
        REMIND,
      );
      expect(outcomes).toEqual([
        { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "rescheduled" },
      ]);
    });

    it.each(["t", "Reminder: your appointment starts at nope.", `Reminder: your appointment starts at ${START}`,
      `Reminded: your appointment starts at ${START}.`, `Reminder: your appointment starts at ${START}!`])(
      "skips a stored text that does not match the template (%s)",
      async (text) => {
        const storage = new InMemoryNotificationStorage();
        await storage.create({
          id: "apt_1:reminder-before",
          appointmentId: "apt_1",
          dueAt: REMIND,
          kind: "reminder-before",
          text,
          state: { status: "pending" },
        });
        const env = setup({ storage });
        env.setTime(REMIND);
        const result = await env.service.dispatchDue();
        expect(result.ok && result.value.outcomes).toEqual([
          { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "rescheduled" },
        ]);
      },
    );

    it.each([
      ["extended", { endAt: "2026-11-28T11:00:00.000Z" }],
      ["removed", {}],
      ["earlier", { endAt: "2026-11-28T10:15:00.000Z" }],
    ])("skips the due question when endAt is %s", async (_name, change) => {
      const { env, outcomes } = await dueWith(
        { startAt: START, endAt: END },
        () => ({ id: "apt_1", startAt: START, ...change }),
        END,
      );
      expect(outcomes.filter((o) => o.notificationId.endsWith("done-question"))).toEqual([
        { notificationId: "apt_1:done-question", outcome: "skipped", reason: "rescheduled" },
      ]);
      expect(env.logged.map((e) => e.subject.id)).not.toContain("apt_1:done-question");
    });

    it("sends the question when endAt is the same instant with another offset", async () => {
      const { outcomes } = await dueWith(
        { startAt: START, endAt: END },
        () => ({ id: "apt_1", startAt: START, endAt: "2026-11-28T11:30:00+01:00" }),
        END,
      );
      expect(outcomes).toContainEqual({ notificationId: "apt_1:done-question", outcome: "sent" });
    });

    it.each([
      ["throws", () => { throw new Error("boom"); }],
      ["is invalid", () => "not a date"],
      ["changes", () => "2026-11-28T12:00:00.000Z"],
    ])("gives one consistent result when startAt %s after validation", async (_name, later) => {
      let reads = 0;
      const flaky: AgendaAppointment = {
        id: "apt_1",
        get startAt(): string {
          reads += 1;
          return reads <= 1 ? START : String(later());
        },
      };
      let live: () => AgendaAppointment = () => ({ id: "apt_1", startAt: START });
      const env = setup({ appointment: () => live() });
      await env.service.planForAppointment({ appointmentId: "apt_1", minutesBefore: 60 });
      live = () => flaky;
      env.setTime(REMIND);
      const result = await env.service.dispatchDue();
      const outcomes = result.ok ? result.value.outcomes : [];
      expect(outcomes).toEqual([{ notificationId: "apt_1:reminder-before", outcome: "sent" }]);
    });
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

  const withStorage = (overrides: Partial<NotificationStorage>) => {
    const inner = new InMemoryNotificationStorage();
    const calls = { replace: 0 };
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: (id, status, n) => {
        calls.replace += 1;
        return inner.replace(id, status, n);
      },
      ...overrides,
    };
    return { inner, calls, storage };
  };

  it.each([
    ["state-conflict", async () => "state-conflict" as const],
    ["throws", async () => Promise.reject(new Error("down"))],
  ])("reports storage-failed when the put-back %s after a log failure", async (_name, putBack) => {
    const inner = new InMemoryNotificationStorage();
    let replaces = 0;
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: (id, status, n) => {
        replaces += 1;
        return replaces === 1 ? inner.replace(id, status, n) : putBack();
      },
    };
    const { service, setTime } = setup({ storage, append: async () => ({ ok: false, error: { kind: "full" } }) });
    await service.planForAppointment(plan);
    setTime(REMIND);
    const result = await service.dispatchDue();
    expect(result.ok && result.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "failed", reason: "storage-failed" },
    ]);
    expect(replaces).toBe(2);
  });

  it("treats a log result whose ok is not true as a log failure", async () => {
    const { service, setTime, storage } = setup({
      append: async () => loose({ ok: "yes" }),
    });
    await service.planForAppointment(plan);
    setTime(REMIND);
    const result = await service.dispatchDue();
    expect(result.ok && result.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "failed", reason: "log-failed" },
    ]);
    expect((await storage.get("apt_1:reminder-before"))?.state).toEqual({ status: "pending" });
  });

  it.each([
    ["malformed", () => ({ id: "other", startAt: "not-a-date" })],
    ["undefined", () => undefined],
    ["a mismatched id", () => ({ id: "other", startAt: START })],
  ])("skips as agenda-unavailable when the agenda returns %s", async (_name, value) => {
    const { service, logged, setTime, storage } = setup({
      appointment: () => ({ id: "apt_1", startAt: START, endAt: END }),
    });
    await service.planForAppointment(plan);
    const bad = createNotificationService({
      agendaSource: { getAppointment: async () => loose(value()) },
      storage,
      actionLog: { append: async () => Promise.reject(new Error("must not log")) },
      now: () => new Date(REMIND),
    });
    setTime(REMIND);
    const result = await bad.dispatchDue();
    expect(result.ok && result.value.outcomes).toEqual([
      { notificationId: "apt_1:reminder-before", outcome: "skipped", reason: "agenda-unavailable" },
    ]);
    expect(logged).toEqual([]);
    expect((await storage.get("apt_1:reminder-before"))?.state).toEqual({ status: "pending" });
  });

  const good: Notification = {
    id: "x:reminder-before",
    appointmentId: "apt_1",
    kind: "reminder-before",
    dueAt: REMIND,
    text: "t",
    state: { status: "pending" },
  };

  it.each([
    ["a non-array", () => ({})],
    ["an invalid item", () => [{ id: "x" }]],
    ["an impossible date", () => [{ ...good, dueAt: "2026-02-30T09:00:00Z" }]],
    ["too many items", () => Array.from({ length: reminderLimits.storedReminders + 1 }, () => good)],
    ["a throw", () => {
      throw new Error("down");
    }],
  ])("reports STORAGE_FAILURE when list returns %s", async (_name, list) => {
    const { storage, calls } = withStorage({ list: async () => loose(list()) });
    const { service, logged, setTime } = setup({ storage });
    setTime(REMIND);
    for (const result of [await service.dispatchDue(), await service.list()]) {
      expect(result.ok === false && result.error.code).toBe("STORAGE_FAILURE");
    }
    expect(calls.replace).toBe(0);
    expect(logged).toEqual([]);
  });

  it("dispatches in dueAt then id order whatever the adapter order", async () => {
    const make = (id: string, dueAt: string): Notification => ({
      ...good,
      id,
      dueAt,
      text: `Reminder: your appointment starts at ${START}.`,
    });
    const items = [
      make("b", "2026-11-28T08:00:00.000Z"),
      make("a", "2026-11-28T08:00:00.000Z"),
      make("c", "2026-11-28T07:00:00.000Z"),
    ];
    const { storage } = withStorage({ list: async () => items, replace: async () => "updated" });
    const { service, logged, setTime } = setup({ storage });
    setTime(REMIND);
    const result = await service.dispatchDue();
    expect(result.ok && result.value.outcomes.map((o) => o.notificationId)).toEqual(["c", "a", "b"]);
    expect(logged.length).toBe(3);
  });

  it("returns copies from list", async () => {
    const { service, storage } = setup();
    await service.planForAppointment(plan);
    const listed = await service.list();
    if (listed.ok) for (const item of listed.value) Object.assign(item, { text: "mutated" });
    expect((await storage.get("apt_1:reminder-before"))?.text).toContain("Reminder");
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

  it("orders by instant before text, then id", async () => {
    const storage = new InMemoryNotificationStorage();
    await storage.create(make("a", "2026-11-28T09:00:00Z"));
    await storage.create(make("b", "2026-11-28T10:00:00+02:00"));
    await storage.create(make("c", "2026-11-28T09:00:00.000Z"));
    expect(await ids(storage)).toEqual(["b", "c", "a"]);
  });

  it("refuses a replace with another id and a capacity over the limit", async () => {
    const storage = new InMemoryNotificationStorage();
    const item = make("a", "2026-01-01T00:00:00.000Z");
    await storage.create(item);
    expect(await storage.replace("a", "pending", make("z", item.dueAt))).toBe("state-conflict");
    expect((await storage.get("a"))?.id).toBe("a");
    expect(() => new InMemoryNotificationStorage(reminderLimits.storedReminders + 1)).toThrow(RangeError);
    expect(() => new InMemoryNotificationStorage(reminderLimits.storedReminders)).not.toThrow();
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

describe("answer", () => {
  const QID = "apt_1:done-question";
  async function sentEnv(options: Parameters<typeof setup>[0] = {}) {
    const env = setup(options);
    await env.service.planForAppointment(plan);
    env.setTime(END);
    await env.service.dispatchDue();
    env.logged.length = 0;
    env.setTime("2026-11-28T11:00:00.000Z");
    return env;
  }
  const ANSWERED_AT = "2026-11-28T11:00:00.000Z";

  it.each([
    ["done", "done"],
    ["not-done", "not-done"],
  ] as const)("stores answer %s, logs once and returns the follow-up", async (value, followUp) => {
    const { service, storage, logged } = await sentEnv();
    const result = await service.answer({ notificationId: QID, value });
    const expected = {
      id: QID,
      appointmentId: "apt_1",
      kind: "done-question",
      dueAt: END,
      text: `Did your appointment of ${START} take place? Answer done or not done.`,
      state: { status: "answered", sentAt: END, answer: { value, answeredAt: ANSWERED_AT } },
    };
    expect(result).toEqual({ ok: true, value: { followUp, notification: expected } });
    expect(await storage.get(QID)).toEqual(expected);
    expect(logged).toEqual([
      {
        actor: { kind: "user" },
        action: "answer",
        at: ANSWERED_AT,
        subject: { kind: "answer", id: QID },
        outcome: { status: "success", detail: `answer=${value}` },
      },
    ]);
    expect(parseNewActionLogEntry(logged[0]).ok).toBe(true);
  });

  it("reads the clock exactly once per answer", async () => {
    let reads = 0;
    const { service } = await sentEnv({ onNow: () => void (reads += 1) });
    reads = 0;
    await service.answer({ notificationId: QID, value: "done" });
    expect(reads).toBe(1);
  });

  it("rejects an unknown id", async () => {
    const { service, logged } = await sentEnv();
    const result = await service.answer({ notificationId: "nope", value: "done" });
    expect(result.ok === false && result.error.code).toBe("REMINDER_NOT_FOUND");
    expect(logged).toEqual([]);
  });

  it("rejects a question that is not sent", async () => {
    const env = setup();
    await env.service.planForAppointment(plan);
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Notification was not sent yet.", field: "notificationId" },
    });
    expect((await env.storage.get(QID))?.state).toEqual({ status: "pending" });
    expect(env.logged).toEqual([]);
  });

  it("rejects a sent reminder-before", async () => {
    const { service, storage, logged } = await sentEnv();
    const result = await service.answer({ notificationId: "apt_1:reminder-before", value: "done" });
    expect(result).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Only a done-question can be answered.", field: "notificationId" },
    });
    expect((await storage.get("apt_1:reminder-before"))?.state.status).toBe("sent");
    expect(logged).toEqual([]);
  });

  it("rejects an already answered question and keeps the first answer", async () => {
    const { service, storage, logged } = await sentEnv();
    await service.answer({ notificationId: QID, value: "done" });
    const again = await service.answer({ notificationId: QID, value: "not-done" });
    expect(again).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Notification was already answered.", field: "notificationId" },
    });
    const stored = await storage.get(QID);
    expect(stored?.state.status === "answered" && stored.state.answer.value).toBe("done");
    expect(logged.length).toBe(1);
  });

  it.each([["maybe"], [""], [undefined], [1]])("rejects value %s", async (value) => {
    const { service, storage, logged } = await sentEnv();
    const result = await service.answer({ notificationId: QID, value: loose(value) });
    expect(result.ok === false && result.error.field).toBe("value");
    expect((await storage.get(QID))?.state.status).toBe("sent");
    expect(logged).toEqual([]);
  });

  it.each([[""], [undefined], [5]])("rejects notificationId %s", async (id) => {
    const { service } = await sentEnv();
    const result = await service.answer({ notificationId: loose(id), value: "done" });
    expect(result.ok === false && result.error.field).toBe("notificationId");
  });

  it("fails on an invalid clock without write or log", async () => {
    const env = await sentEnv();
    const storage = env.storage;
    const logged: NewActionLogEntry[] = [];
    const service = createNotificationService({
      agendaSource: { getAppointment: async () => null },
      storage,
      actionLog: { append: async (e) => (logged.push(e), { ok: true, value: { ...e, id: "l", seq: 1 } }) },
      now: () => new Date(Number.NaN),
    });
    const result = await service.answer({ notificationId: QID, value: "done" });
    expect(result.ok === false && result.error.code).toBe("CLOCK_FAILURE");
    expect((await storage.get(QID))?.state.status).toBe("sent");
    expect(logged).toEqual([]);
  });

  it("lets only one of two concurrent answers win", async () => {
    const env = await sentEnv();
    const [a, b] = await Promise.all([
      env.service.answer({ notificationId: QID, value: "done" }),
      env.service.answer({ notificationId: QID, value: "not-done" }),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(env.logged.length).toBe(1);
  });

  it("returns an error on a state conflict and logs nothing", async () => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: async (id, expected, n) =>
        expected === "sent" && n.state.status === "answered"
          ? "state-conflict"
          : inner.replace(id, expected, n),
    };
    const env = await sentEnv({ storage });
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Notification state conflict.", field: "notificationId" },
    });
    expect((await storage.get(QID))?.state.status).toBe("sent");
    expect(env.logged).toEqual([]);
  });

  it("maps a not-found replace", async () => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: async (id, expected, n) =>
        n.state.status === "answered" ? "not-found" : inner.replace(id, expected, n),
    };
    const env = await sentEnv({ storage });
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result.ok === false && result.error.code).toBe("REMINDER_NOT_FOUND");
  });

  it.each([
    ["ok false", async (): Promise<ActionLogAppendResult> => ({ ok: false, error: { kind: "full" } })],
    ["a rejection", async (): Promise<ActionLogAppendResult> => { throw new Error("down"); }],
  ])("puts the question back to sent when the log fails with %s", async (_name, fail) => {
    let broken = false;
    const logged: NewActionLogEntry[] = [];
    const env = await sentEnv({
      append: async (entry) => {
        if (broken) return fail();
        logged.push(entry);
        return { ok: true, value: { ...entry, id: "l", seq: 1 } };
      },
    });
    logged.length = 0;
    broken = true;
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result).toEqual({
      ok: false,
      error: { code: "DEPENDENCY_FAILURE", message: "Answer was not logged." },
    });
    expect((await env.storage.get(QID))?.state).toEqual({ status: "sent", sentAt: END });
    broken = false;
    const retry = await env.service.answer({ notificationId: QID, value: "not-done" });
    expect(retry.ok && retry.value.followUp).toBe("not-done");
    expect(logged.length).toBe(1);
  });

  it("succeeds when the storage list fails after the answer is committed", async () => {
    const inner = new InMemoryNotificationStorage();
    let broken = false;
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: async () => {
        if (broken) throw new Error("list down");
        return inner.list();
      },
      replace: (id, expected, n) => inner.replace(id, expected, n),
    };
    const env = await sentEnv({ storage });
    broken = true;
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result.ok && result.value.followUp).toBe("done");
    expect((await inner.get(QID))?.state.status).toBe("answered");
    expect(env.logged.length).toBe(1);
  });

  it("reports CLOCK_FAILURE when the clock is before sentAt, and writes nothing", async () => {
    const env = await sentEnv();
    env.setTime("2026-11-28T10:29:59.999Z");
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result).toEqual({
      ok: false,
      error: { code: "CLOCK_FAILURE", message: "Notification clock failed." },
    });
    expect((await env.storage.get(QID))?.state).toEqual({ status: "sent", sentAt: END });
    expect(env.logged).toEqual([]);
  });

  it("accepts a clock equal to sentAt", async () => {
    const env = await sentEnv();
    env.setTime(END);
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result.ok && result.value.followUp).toBe("done");
  });

  it("reports STORAGE_FAILURE when storage returns another id, and writes nothing", async () => {
    const inner = new InMemoryNotificationStorage();
    const replaced: string[] = [];
    const env0 = await sentEnv({ storage: inner });
    const original = await inner.get(QID);
    if (original === null) throw new Error("missing");
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: async () => ({ ...original, id: "apt_2:done-question", appointmentId: "apt_2" }),
      list: () => inner.list(),
      replace: async (id, expected, n) => {
        replaced.push(id);
        return inner.replace(id, expected, n);
      },
    };
    const service = createNotificationService({
      agendaSource: { getAppointment: async () => null },
      storage,
      actionLog: {
        append: async (entry) => {
          env0.logged.push(entry);
          return { ok: true, value: { ...entry, id: "l", seq: 1 } };
        },
      },
      now: () => new Date(ANSWERED_AT),
    });
    const result = await service.answer({ notificationId: QID, value: "done" });
    expect(result.ok === false && result.error.code).toBe("STORAGE_FAILURE");
    expect(replaced).toEqual([]);
    expect(env0.logged).toEqual([]);
    expect((await inner.get(QID))?.state.status).toBe("sent");
  });

  it("reports STORAGE_FAILURE when the put-back fails", async () => {
    const inner = new InMemoryNotificationStorage();
    const storage: NotificationStorage = {
      create: (n) => inner.create(n),
      get: (id) => inner.get(id),
      list: () => inner.list(),
      replace: async (id, expected, n) =>
        expected === "answered" ? "state-conflict" : inner.replace(id, expected, n),
    };
    let broken = false;
    const env = await sentEnv({
      storage,
      append: async (entry) =>
        broken ? { ok: false, error: { kind: "full" } } : { ok: true, value: { ...entry, id: "l", seq: 1 } },
    });
    broken = true;
    const result = await env.service.answer({ notificationId: QID, value: "done" });
    expect(result.ok === false && result.error.code).toBe("STORAGE_FAILURE");
  });
});

describe("followUpState", () => {
  const base = { appointmentId: "a", dueAt: END, text: "t" } as const;
  const question = (state: Extract<Notification, { kind: "done-question" }>["state"]): Notification => ({
    ...base,
    id: "a:done-question",
    kind: "done-question",
    state,
  });
  const reminder: Notification = {
    ...base,
    id: "a:reminder-before",
    kind: "reminder-before",
    state: { status: "sent", sentAt: START },
  };
  const answer = (value: "done" | "not-done") =>
    question({ status: "answered", sentAt: END, answer: { value, answeredAt: END } });

  it.each([
    ["nothing", [], "upcoming"],
    ["only a reminder", [reminder], "upcoming"],
    ["pending", [reminder, question({ status: "pending" })], "upcoming"],
    ["sent", [reminder, question({ status: "sent", sentAt: END })], "awaiting-answer"],
    ["done", [reminder, answer("done")], "done"],
    ["not-done", [reminder, answer("not-done")], "not-done"],
    ["sent then done", [question({ status: "sent", sentAt: END }), answer("done")], "done"],
    ["not-done then sent", [answer("not-done"), question({ status: "sent", sentAt: END })], "not-done"],
    ["done then sent", [answer("done"), question({ status: "sent", sentAt: END })], "done"],
  ] as const)("%s is %s", (_name, items, expected) => {
    expect(followUpState(items)).toBe(expected);
  });
});

describe("dispatch and answer serialization", () => {
  const QID = "apt_1:done-question";
  type Pending = { resolve: (ok: boolean) => void };

  async function status(storage: NotificationStorage, id: string) {
    const parsed = parseNotification(await storage.get(id));
    return parsed.ok ? parsed.value.state : undefined;
  }

  async function flush() {
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
  }

  function holdSent(heldId: string) {
    const held: Pending[] = [];
    const entries: NewActionLogEntry[] = [];
    const append: ActionLogWriter["append"] = (entry) => {
      const ok = (): ActionLogAppendResult => {
        entries.push(entry);
        return { ok: true, value: { ...entry, id: "log", seq: entries.length } };
      };
      if (entry.action !== "notification-sent" || entry.subject.id !== heldId) {
        return Promise.resolve(ok());
      }
      return new Promise<ActionLogAppendResult>((resolve) => {
        held.push({ resolve: (success) => resolve(success ? ok() : { ok: false, error: { kind: "full" } }) });
      });
    };
    return { held, entries, append };
  }

  async function raceEnv() {
    const hold = holdSent(QID);
    const env = setup({ append: hold.append });
    await env.service.planForAppointment(plan);
    env.setTime(END);
    const dispatch = env.service.dispatchDue();
    await flush();
    expect(hold.held).toHaveLength(1);
    expect((await status(env.storage, QID))?.status).toBe("sent");
    const answer = env.service.answer({ notificationId: QID, value: "done" });
    await flush();
    return { ...env, hold, dispatch, answer };
  }

  it("rejects an answer that arrives while a failed dispatch log rolls back", async () => {
    const { hold, dispatch, answer, storage } = await raceEnv();
    hold.held[0]?.resolve(false);
    const report = await dispatch;
    const result = await answer;
    expect(report.ok && report.value.outcomes.map((item) => item.outcome)).toEqual([
      "sent",
      "failed",
    ]);
    expect(result).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Notification was not sent yet.", field: "notificationId" },
    });
    expect(await status(storage, QID)).toEqual({ status: "pending" });
    expect(hold.entries.map((entry) => entry.action)).toEqual(["notification-sent"]);
  });

  it("answers after a successful dispatch and logs sent before answer", async () => {
    const { hold, dispatch, answer, storage } = await raceEnv();
    hold.held[0]?.resolve(true);
    await dispatch;
    const result = await answer;
    expect(result.ok).toBe(true);
    expect((await status(storage, QID))?.status).toBe("answered");
    expect(hold.entries.map((entry) => `${entry.action}:${entry.subject.id}`)).toEqual([
      "notification-sent:apt_1:reminder-before",
      `notification-sent:${QID}`,
      `answer:${QID}`,
    ]);
  });

  it("reads the answer clock after waiting for the lock", async () => {
    const hold = holdSent(QID);
    const env = setup({ append: hold.append });
    await env.service.planForAppointment(plan);
    env.setTime(END);
    const dispatch = env.service.dispatchDue();
    await flush();
    expect(hold.held).toHaveLength(1);
    env.setTime(START);
    const answer = env.service.answer({ notificationId: QID, value: "done" });
    await flush();
    const later = "2026-11-28T10:45:00.000Z";
    env.setTime(later);
    hold.held[0]?.resolve(true);
    await dispatch;
    const result = await answer;
    expect(result.ok).toBe(true);
    expect(await status(env.storage, QID)).toEqual({
      status: "answered",
      sentAt: END,
      answer: { value: "done", answeredAt: later },
    });
    expect(hold.entries.map((entry) => `${entry.action}:${entry.subject.id}`).slice(-2)).toEqual([
      `notification-sent:${QID}`,
      `answer:${QID}`,
    ]);
  });

  it("does not block different ids on each other", async () => {
    const hold = holdSent("apt_2:done-question");
    let time = new Date("2026-11-27T08:00:00.000Z");
    const later = { startAt: "2026-11-29T10:00:00.000Z", endAt: "2026-11-29T10:30:00.000Z" };
    const storage = new InMemoryNotificationStorage();
    const service = createNotificationService({
      agendaSource: {
        getAppointment: async (id) =>
          id === "apt_1"
            ? { id, startAt: START, endAt: END }
            : id === "apt_2"
              ? { id, ...later }
              : null,
      },
      storage,
      actionLog: { append: hold.append },
      now: () => time,
    });
    await service.planForAppointment(plan);
    time = new Date(END);
    await service.dispatchDue();
    await service.planForAppointment({ appointmentId: "apt_2", minutesBefore: 60 });
    time = new Date("2026-11-29T10:30:00.000Z");
    const dispatch = service.dispatchDue();
    await flush();
    expect(hold.held).toHaveLength(1);
    let settled = false;
    const answer = service.answer({ notificationId: QID, value: "done" }).then((result) => {
      settled = true;
      return result;
    });
    await flush();
    expect(settled).toBe(true);
    expect((await answer).ok).toBe(true);
    hold.held[0]?.resolve(true);
    await dispatch;
  });

  it("re-checks pending inside the lock: plan lookup plus two dispatch lookups only", async () => {
    let lookups = 0;
    const env = setup({
      appointment: () => {
        lookups += 1;
        return { id: "apt_1", startAt: START, endAt: END };
      },
    });
    await env.service.planForAppointment(plan);
    env.setTime(END);
    const [first, second] = await Promise.all([env.service.dispatchDue(), env.service.dispatchDue()]);
    expect(first.ok && first.value.outcomes.map((item) => item.outcome)).toEqual(["sent", "sent"]);
    expect(second.ok && second.value.outcomes.map((item) => item.outcome)).toEqual([
      "skipped",
      "skipped",
    ]);
    expect(lookups).toBe(3);
  });
});
