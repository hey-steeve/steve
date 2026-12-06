"use client";

import { useRef, useState, useTransition } from "react";
import { allowPremiumAction } from "../../community/plan";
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
  const inFlight = useRef(false);
  const run = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    startTransition(async () => {
      try {
        if (!allowPremiumAction("booking-call")) {
          setOutcome({ kind: "done", outcome: { kind: "locked", feature: "booking-call" } });
          return;
        }
        setOutcome({ kind: "done", outcome: await bookPractitionerAction({ practitioner: rpps, scenario }) });
      } catch {
        setOutcome({ kind: "done", outcome: { kind: "failure", reason: "booking-failed" } });
      } finally {
        inFlight.current = false;
      }
    });
  };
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
