"use server";

import { revalidatePath } from "next/cache";
import { getDemoRuntime } from "../../server/demo/demo-runtime";
import { answerFailure, dispatchedOutcome, nextDueAt, parseAnswerValue, parseNotificationId } from "./outcome";
import type { AdvanceOutcome, AnswerOutcome } from "./outcome";

function refresh() {
  for (const path of ["/reminders", "/agenda", "/"]) revalidatePath(path);
}

/** Demo only: jump the demo clock to the next pending notification and send what is due. */
export async function advanceDemoClock(): Promise<AdvanceOutcome> {
  try {
    const demo = getDemoRuntime();
    const now = await demo.now();
    const listed = await demo.read((runtime) => runtime.notifications.list());
    if (!listed.ok) return { status: "error" };
    const target = nextDueAt(listed.value, now);
    if (target === undefined) return { status: "nothing-due" };
    await demo.setTime(target);
    const report = await demo.mutate((runtime) => runtime.notifications.dispatchDue());
    if (!report.ok) return { status: "error" };
    refresh();
    return dispatchedOutcome(report.value.outcomes);
  } catch {
    return { status: "error" };
  }
}

export async function answerFollowUp(notificationId: unknown, value: unknown): Promise<AnswerOutcome> {
  const id = parseNotificationId(notificationId);
  const answer = parseAnswerValue(value);
  if (id === undefined || answer === undefined) return { status: "invalid" };
  try {
    const result = await getDemoRuntime().mutate((runtime) => runtime.notifications.answer({ notificationId: id, value: answer }));
    if (!result.ok) return answerFailure(result.error.code);
    refresh();
    return { status: "answered", followUp: result.value.followUp };
  } catch {
    return { status: "error" };
  }
}
