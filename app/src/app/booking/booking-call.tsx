"use client";

import { useState, useTransition } from "react";
import { useLocale, useT } from "../../i18n";
import { BookingCallButton, BookingCallResult } from "../../ui/organisms";
import { bookPractitionerAction } from "./actions";
import { callView, type CallState } from "./call-view";
import type { BookingScenario } from "./scenario";

export function BookingCall({ rpps, practitionerName, scenario, searchHref }: {
  rpps: string; practitionerName: string; scenario: BookingScenario; searchHref: string;
}) {
  const t = useT();
  const locale = useLocale();
  const [pending, startTransition] = useTransition();
  const [outcome, setOutcome] = useState<CallState>();
  const run = () => startTransition(async () => {
    try {
      setOutcome({ kind: "done", outcome: await bookPractitionerAction({ practitioner: rpps, scenario }) });
    } catch {
      setOutcome({ kind: "done", outcome: { kind: "failure", reason: "booking-failed" } });
    }
  });
  const state = pending ? { kind: "pending" as const } : outcome;
  const view = state && callView(state, t, locale, practitionerName, searchHref);
  return (
    <>
      {(!outcome || pending) && <BookingCallButton label={t("booking.call")} onClick={run} pending={pending} />}
      {view && <BookingCallResult label={t("booking.result.label")} busy={pending} timelineLabel={t("booking.call.progress.label")}
        view={view} retryLabel={t("booking.result.retry")} onRetry={view.retry ? run : undefined} />}
    </>
  );
}
