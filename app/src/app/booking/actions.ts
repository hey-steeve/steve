"use server";

import { cookies } from "next/headers";
import { PLAN_COOKIE, parsePlan } from "../../community/plan-cookie";
import { bookSelectedPractitioner } from "../../server/booking/book-practitioner";
import type { BookSelectedOutcome } from "../../server/booking/book-practitioner";
import { getDemoRuntime } from "../../server/demo/demo-runtime";

/** The client sends an RPPS string only. The server resolves the practitioner. */
export async function bookPractitionerAction(input: unknown): Promise<BookSelectedOutcome> {
  try {
    const plan = parsePlan((await cookies()).get(PLAN_COOKIE)?.value);
    return await bookSelectedPractitioner(input, { demo: getDemoRuntime(), plan });
  } catch {
    return { kind: "failure", reason: "booking-failed" };
  }
}
