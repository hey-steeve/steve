"use server";

import { revalidatePath } from "next/cache";
import { accept, propose } from "../../server/chat/lab-proposal";
import { demoModeOn } from "../../server/demo/demo-mode";
import { getDemoRuntime } from "../../server/demo/demo-runtime";

export async function proposeLabAppointment() {
  if (!demoModeOn()) return { kind: "unavailable" } as const;
  try {
    return await propose(getDemoRuntime());
  } catch {
    return { kind: "error" } as const;
  }
}

export async function acceptLabAppointment(proposalId: unknown) {
  if (!demoModeOn()) return { kind: "unavailable" } as const;
  try {
    const result = await accept(getDemoRuntime(), proposalId);
    if (result.kind === "confirmed") {
      revalidatePath("/agenda");
      revalidatePath("/reminders");
      revalidatePath("/");
    }
    return result;
  } catch {
    return { kind: "error" } as const;
  }
}
