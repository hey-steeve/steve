"use server";

import { revalidatePath } from "next/cache";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { outcomeFromIgnore, outcomeFromValidate, parseConfirmationId, type InboxOutcome } from "./outcome.ts";

function refresh(outcome: InboxOutcome): InboxOutcome {
  if (outcome.status !== "error") {
    revalidatePath("/inbox");
    revalidatePath("/agenda");
    revalidatePath("/");
  }
  return outcome;
}

export async function validateConfirmation(id: unknown): Promise<InboxOutcome> {
  const checked = parseConfirmationId(id);
  if (checked === undefined) return { status: "error" };
  try {
    return refresh(outcomeFromValidate(await getDemoRuntime().mutate((runtime) => runtime.validateEmailConfirmation(checked))));
  } catch {
    return { status: "error" };
  }
}

export async function ignoreConfirmation(id: unknown): Promise<InboxOutcome> {
  const checked = parseConfirmationId(id);
  if (checked === undefined) return { status: "error" };
  try {
    return refresh(outcomeFromIgnore(await getDemoRuntime().mutate((runtime) => runtime.ignoreEmailConfirmation(checked))));
  } catch {
    return { status: "error" };
  }
}
