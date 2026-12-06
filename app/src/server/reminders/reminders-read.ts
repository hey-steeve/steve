/** Server only. Reads the Reminders page data from the demo runtime. */
import { followUpState } from "@steve/reminders";
import type { FollowUpState } from "@steve/reminders";
import type { Notification } from "@steve/shared";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { reminderStatus } from "../agenda/agenda-read.ts";
import { scripted } from "../view-models/index.ts";
import type { Sourced } from "../view-models/index.ts";

type DoneQuestion = Extract<Notification, { readonly kind: "done-question" }>;

export type ReminderItemData = {
  readonly appointmentId: string;
  readonly practitionerName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reminder?: {
    readonly notificationId: string;
    readonly dueAt: string;
    readonly channel: "sms";
    readonly status: ReturnType<typeof reminderStatus>;
  };
  readonly doneQuestion?: {
    readonly notificationId: string;
    readonly dueAt: string;
    readonly state: DoneQuestion["state"]["status"];
    readonly answer?: "done" | "not-done";
  };
  readonly followUp: FollowUpState;
};

export type ReminderItem = Sourced<ReminderItemData>;
export type RemindersView = { readonly status: "ok"; readonly now: string; readonly items: readonly ReminderItem[] } | { readonly status: "error" };

export async function readRemindersView(demo: DemoRuntime): Promise<RemindersView> {
  try {
    const now = await demo.now();
    const items = await demo.read(async (runtime) => {
      const listed = runtime.agenda.list();
      if (listed.status !== "success") throw new Error("reminders read: agenda failed");
      const notifications = await runtime.notifications.list();
      if (!notifications.ok) throw new Error("reminders read: notifications failed");
      return listed.value.flatMap((appointment) => {
        const own = notifications.value.filter((item) => item.appointmentId === appointment.id);
        if (own.length === 0) return [];
        const reminder = own.find((item) => item.kind === "reminder-before");
        const question = own.find((item) => item.kind === "done-question");
        return [scripted<ReminderItemData>({
          appointmentId: appointment.id,
          practitionerName: appointment.practitioner.name,
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
          ...(reminder?.kind === "reminder-before" && {
            reminder: { notificationId: reminder.id, dueAt: reminder.dueAt, channel: "sms" as const, status: reminderStatus(reminder.state) },
          }),
          ...(question?.kind === "done-question" && {
            doneQuestion: {
              notificationId: question.id,
              dueAt: question.dueAt,
              state: question.state.status,
              ...(question.state.status === "answered" && { answer: question.state.answer.value }),
            },
          }),
          followUp: followUpState(own),
        })];
      });
    });
    return { status: "ok", now: now.toISOString(), items: [...items].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)) };
  } catch {
    return { status: "error" };
  }
}
