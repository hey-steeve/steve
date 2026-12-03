# reminders

## Role

`@steve/reminders` schedules and dispatches appointment or declared-medication
reminders by simulated SMS or call. Every reminder is linked to an appointment
that still exists in Agenda. The package does not import `@steve/agenda`;
orchestrators adapt Agenda to the local `AgendaSource` port.

The core is deterministic and side-effect free apart from its injected ports.
It does not start a timer, worker, or background loop.

## Public API

The package exports its public API from `src/index.ts`:

- `createReminderService(dependencies)` creates the reminder service.
- `planAppointmentReminders(input)` calculates side-effect-free appointment
  reminder proposals from orchestrator-supplied rules.
- `InMemoryReminderStorage` is a bounded, defensive in-memory adapter.
- `AgendaSource` looks up an appointment by identifier.
- `ReminderSender` sends a prepared message through `sms` or `call`.
- `ScriptedReminderSender` runs deterministic in-memory delivery scenarios for
  tests, demos, and local integrations.
- `ScriptedReminderScenario` assigns ordered safe steps to a reminder
  identifier.
- `ScriptedReminderStep` is a discriminated `sent`, `rejected`, or simulated
  `failure` step.
- `ReminderStorage` allows persistence to be replaced without changing the
  domain service.
- `reminderChannels` and `reminderLimits` expose accepted channels and bounds.

```ts
import {
  InMemoryReminderStorage,
  createReminderService,
  type AgendaSource,
  type ReminderSender,
} from "@steve/reminders";

const agendaSource: AgendaSource = {
  async getAppointment(appointmentId) {
    return appointmentId === "apt_synthetic"
      ? {
          id: "apt_synthetic",
          startAt: "2026-11-28T10:00:00+01:00",
          title: "Synthetic appointment",
        }
      : null;
  },
};

const sender: ReminderSender = {
  async send(message) {
    // A demo adapter can inspect message.channel and simulate delivery.
    return { ok: true };
  },
};

const reminders = createReminderService({
  agendaSource,
  sender,
  storage: new InMemoryReminderStorage(),
  now: () => new Date("2026-11-27T09:00:00.000Z"),
  generateId: () => "rem_synthetic",
});

await reminders.schedule({
  appointmentId: "apt_synthetic",
  remindAt: "2026-11-28T08:00:00+01:00",
  channel: "sms",
  details: { type: "appointment" },
});

// The application orchestrator calls this explicitly when it wants due work.
await reminders.dispatchDue();
```

All service operations return a discriminated `ReminderResult<T>`. Reminder
records also use discriminated states: `scheduled`, `dispatching`, `sent`,
`failed`, and `cancelled`.

## Reminder types and channels

`details` is a discriminated union:

- `{ type: "appointment" }` produces a sober deterministic reminder using only
  explicit Agenda fields.
- `{ type: "medication", instruction }` copies the declared instruction into
  the message. It never invents a dose, frequency, indication, treatment, or
  medical advice.

The supported channels are `sms` and `call`. Both go through the same injected
`ReminderSender`; this core contains no Twilio or real delivery integration.

## Appointment reminder planning

`planAppointmentReminders` calculates appointment reminder proposals without
storing or sending them. The orchestrator supplies every rule; the package has
no default delay, channel, or reminder policy.

```ts
const plan = await reminders.planAppointmentReminders({
  appointmentId: "apt_synthetic",
  rules: [
    { minutesBefore: 24 * 60, channel: "sms" },
    { minutesBefore: 2 * 60, channel: "call" },
  ],
});

if (plan.ok) {
  for (const proposal of plan.value.planned) {
    await reminders.schedule(proposal);
  }
}
```

The planner looks up the appointment once through `AgendaSource`, validates its
start timestamp, reads the injected clock once, and subtracts elapsed minutes
from the appointment instant. Offset and daylight-saving transitions therefore
do not change the duration calculation. Every planned proposal contains only
`{ type: "appointment" }` details and can be passed directly to `schedule()`.

The result separates:

- `planned`, containing proposals whose calculated time is strictly after the
  injected clock; and
- `skipped`, containing every rule whose calculated time is at or before the
  clock, with the stable `not-in-future` reason.

Planned proposals are ordered by ascending `remindAt`, then by channel when two
instants match. Skipped rules retain their validated input order. Duplicate
rules with the same channel and `minutesBefore` are rejected rather than
silently collapsed.

`reminderLimits.appointmentPlanRules` allows at most 20 rules per plan.
`reminderLimits.appointmentPlanMinutesBefore` allows at most 525,600 minutes
before an appointment. A plan must contain at least one rule, and every offset
must be a strictly positive integer within that public limit.

Planning is only a proposal. It does not call `ReminderSender`, write to
`ReminderStorage`, generate reminder identifiers, or schedule background work.
The orchestrator decides which planned proposals to pass to `schedule()`. No
timer, worker, retry policy, Twilio adapter, real delivery, or App integration
is included.

## Notifications

`createNotificationService` plans and dispatches notifications for an
appointment. The model is the `Notification` contract from `@steve/shared`.
The package depends on `@steve/shared`. It still does not import
`@steve/agenda`.

- `planForAppointment({ appointmentId, minutesBefore })` creates a
  `reminder-before` notification due at `startAt` minus `minutesBefore`. That
  time must be strictly after the clock.
- With `endAt` on the agenda appointment, it also creates a `done-question`
  due at `endAt`. `endAt` is optional, must be ISO with `Z` or a numeric
  offset, and must be after `startAt`. Without `endAt`, no `done-question` is
  planned. An invalid `endAt` is `INVALID_INPUT` with `field: "endAt"`.
- Ids are `<appointmentId>:reminder-before` and `<appointmentId>:done-question`.
  If either id exists, the whole plan is refused with `DUPLICATE_REMINDER`.
- Texts are fixed and informative. They carry only the start time. They never
  carry the title or the place.
- `dispatchDue()` takes pending notifications with `dueAt` at or before the
  injected clock, in `dueAt` then id order. It checks Agenda again. A missing
  appointment is skipped and stays pending. A notification whose appointment
  moved (its text no longer matches the current `startAt`) is skipped as
  `rescheduled` and stays pending. It marks the notification `sent`
  with a state-checked replace, then appends one `notification-sent` action
  log entry (`subject: notification`, `detail: kind=<kind>`) through
  `ActionLogWriter`. If the append fails, the notification returns to
  `pending` and a later call retries.
- `sent` means the notification is published in storage with a `sentAt`. There
  is no push delivery.
- `NotificationStorage` has `create`, `get`, `list`, and a state-checked
  `replace`. `InMemoryNotificationStorage` is bounded. At the cap, `create`
  returns `full` and drops nothing. A durable server-only file adapter lives in
  `app/src/server/persistence/notification-file.ts`. It is still single
  process and single writer.
- Limits: single process, single writer. Dispatch and answer are serialized per
  notification id within one service instance; two service instances on the
  same storage are not coordinated. No timer. No push delivery. A plan
  that hits the cap between its two creates can leave the reminder stored
  without the question. After a partial plan the retry is refused as
  `DUPLICATE_REMINDER`; part 2 or a follow-up handles repair.

## Scripted sender

`ScriptedReminderSender` implements `ReminderSender` without a network request,
timer, worker, provider credential, or real phone number. Each send consumes the
next configured step for that reminder identifier:

- `sent` returns exactly `{ ok: true }`;
- `rejected` returns exactly `{ ok: false }`; and
- `failure` throws the generic `Scripted reminder delivery failed` error.

An unknown reminder or an exhausted sequence safely returns `{ ok: false }`.
The adapter records every valid send attempt, including rejected and failed
attempts. `getHistory()` returns defensive copies in attempt order.

```ts
import {
  InMemoryReminderStorage,
  ScriptedReminderSender,
  createReminderService,
} from "@steve/reminders";

const sender = new ScriptedReminderSender([
  {
    reminderId: "rem_synthetic",
    steps: [
      { kind: "rejected" },
      { kind: "sent" },
    ],
  },
]);

let now = new Date("2026-11-27T09:00:00.000Z");
const reminders = createReminderService({
  agendaSource: {
    async getAppointment() {
      return {
        id: "apt_synthetic",
        startAt: "2026-11-28T10:00:00.000Z",
        title: "Synthetic appointment",
      };
    },
  },
  sender,
  storage: new InMemoryReminderStorage(),
  now: () => new Date(now),
  generateId: () => "rem_synthetic",
});

await reminders.schedule({
  appointmentId: "apt_synthetic",
  remindAt: "2026-11-27T10:00:00.000Z",
  channel: "sms",
  details: { type: "appointment" },
});

now = new Date("2026-11-27T10:00:00.000Z");
await reminders.dispatchDue(); // rejected; the reminder becomes failed
await reminders.dispatchDue(); // sent; the explicit retry succeeds
```

The constructor copies and validates its configuration. It rejects duplicate
reminder identifiers, unknown or structurally ambiguous steps, and values over
these exported limits:

- `MAX_SCRIPTED_REMINDERS` is 100 scenarios;
- `MAX_SCRIPTED_STEPS_PER_REMINDER` is 20 steps per scenario;
- `MAX_SCRIPTED_HISTORY_ENTRIES` is 200 retained attempts; and
- `MAX_SCRIPTED_MESSAGE_BODY_CHARACTERS` is 1,000 characters.

`historyLimit` may reduce retained history but cannot exceed the package
maximum. The adapter never mutates its scenario configuration or a received
`ReminderMessage`.

## Scheduling rules

- `AgendaSource.getAppointment` must return the requested appointment when the
  reminder is scheduled.
- `remindAt` must be a valid ISO timestamp with `Z` or an explicit numeric
  offset.
- `remindAt` must be strictly after the injected clock and strictly before the
  appointment start.
- Identifiers, appointment display fields, medication instructions, stored
  lists, and in-memory capacity are bounded by `reminderLimits`.
- A combination of appointment identifier, reminder type, channel, and
  normalized reminder time can be stored only once. Cancellation does not
  release that deduplication key.
- Listing is deterministic: reminder time first, then reminder identifier.

## Cancellation

`cancel(id)` transitions a scheduled or failed reminder to `cancelled`. A
second cancellation succeeds with the explicit `already-cancelled` outcome.
Sent and currently dispatching reminders return `REMINDER_NOT_CANCELLABLE`.

If Agenda no longer contains an appointment when its reminder becomes due,
`dispatchDue` cancels the reminder with the `appointment-missing` reason and
does not call the sender.

## Dispatch behavior

`dispatchDue` is the only dispatch trigger. An external orchestrator must call
it; this package never creates a timer or background process.

Due reminders are processed by reminder time and then identifier. Before every
attempt, the service checks Agenda again and atomically claims the reminder as
`dispatching`. Sent, cancelled, or already-dispatching reminders are not sent.
This prevents overlapping calls on the same storage adapter from sending the
same reminder twice.

The sender receives a defensive copy of a deterministic message. Only an exact
`{ ok: true }` response counts as success. Exceptions, explicit rejection, and
invalid or ambiguous responses transition the reminder to `failed` with the
generic `delivery-failed` reason. Provider exception messages are never
returned or stored.

A failed reminder is eligible for another attempt only when an orchestrator
calls `dispatchDue` again. There is no automatic retry or retry timer. The
`attemptCount` records each claimed delivery attempt.

## Storage

`ReminderStorage` is injected. Implementations must preserve atomic `create`
and compare-state `replace` behavior so deduplication and dispatch claims stay
safe. The supplied `InMemoryReminderStorage`:

- defaults to at most 1,000 reminders and accepts a smaller capacity;
- copies nested reminder data on write and read;
- keeps deduplication keys after cancellation; and
- is intended for tests and demos, not durable production state.

Storage and dependency failures are converted to bounded generic errors. The
core does not log patient content.

## Answer and follow-up state

`NotificationService.answer({ notificationId, value })` takes `done` or
`not-done` for a sent `done-question`. It returns the answered notification and
the follow-up state of that appointment.

The follow-up state is derived, not stored. It reads the `done-question` of the
appointment: none or `pending` is `upcoming`, `sent` is `awaiting-answer`,
answered `done` is `done`, answered `not-done` is `not-done`. Without `endAt`
there is no question, so the follow-up stays `upcoming`. `answer` does not read
storage again: it derives the state from the answered question it just wrote.
An answered question wins over a sent one.

Errors: `INVALID_INPUT` for a bad value or id, a `reminder-before`, a question
not sent yet, an already answered question, and a state conflict (two
concurrent answers: one wins). `REMINDER_NOT_FOUND` for an unknown id.
`STORAGE_FAILURE` for a storage error or a stored id that differs from the
requested one. `CLOCK_FAILURE` for a bad clock or a clock before `sentAt`. The clock is read before any write.

A success writes one action log entry (actor user, action `answer`, subject
kind `answer`). If the log fails, the notification goes back to `sent` and the
call returns `DEPENDENCY_FAILURE`; if that put-back fails, `STORAGE_FAILURE`.
The file adapter is single process, so the state check is not cross-process.

## Safety boundaries

The feature schedules and relays declared information. It does not diagnose,
interpret health content, prescribe, recommend a treatment change, or generate
messages with an LLM. Tests and examples use synthetic data only.

## Check

```sh
pnpm --filter @steve/reminders test
pnpm --filter @steve/reminders typecheck
```

## Not included yet

- Twilio, real SMS, and real outbound calls.
- Distributed locking.
- A multi-process or multi-writer notification store (the file adapter is
  single process and single writer).
- Push delivery of notifications.
- An application-level scheduler or worker that calls `dispatchDue`.
- Integration with `app/` or a concrete Agenda adapter.
- Patient-facing UI.
