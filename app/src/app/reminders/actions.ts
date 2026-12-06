"use server";

import { revalidatePath } from "next/cache";
import { getDemoRuntime } from "../../server/demo/demo-runtime";
import { answerFailure, dispatchedOutcome, nextDueAt, parseAnswerValue, parseNotificationId } from "./outcome";
import type { AdvanceOutcome, AnswerOutcome } from "./outcome";

function refresh() {
  for (const path of ["/reminders", "/agenda", "/"]) revalidatePath(path);
}

let advanceChain: Promise<unknown> = Promise.resolve();

async function advanceOnce(): Promise<AdvanceOutcome> {
  const demo = getDemoRuntime();
  let moved = false;
  try {
    const now = await demo.now();
    const listed = await demo.read((runtime) => runtime.notifications.list());
    if (!listed.ok) return { status: "error" };
    const target = nextDueAt(listed.value);
    if (target === undefined) return { status: "nothing-due" };
    if (target.getTime() > now.getTime()) {
      await demo.advanceTime(target.getTime() - now.getTime());
      moved = true;
    }
    const report = await demo.mutate((runtime) => runtime.notifications.dispatchDue());
    if (!report.ok) return { status: "error" };
    return dispatchedOutcome(report.value.outcomes);
  } catch {
    return { status: "error" };
  } finally {
    if (moved) refresh();
  }
}

/** Demo only: move the demo clock forward to the next pending notification and send what is due. One advance runs at a time. */
export async function advanceDemoClock(): Promise<AdvanceOutcome> {
  const run = advanceChain.then(advanceOnce, advanceOnce);
  advanceChain = run;
  return await run;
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
