"use client";

import type { ComponentProps } from "react";
import { useState, useTransition } from "react";
import { useT } from "../../i18n";
import { ActionPanel } from "../../ui/organisms";
import { advanceDemoClock } from "./actions";
import { advanceMessageKey } from "./outcome";
import type { AdvanceOutcome } from "./outcome";

/** Demo control: the clock jump is scripted, so the panel carries the Demo tag. */
export function AdvanceClock({ headingLevel }: { headingLevel?: ComponentProps<typeof ActionPanel>["headingLevel"] }) {
  const t = useT();
  const [outcome, setOutcome] = useState<AdvanceOutcome>();
  const [pending, startTransition] = useTransition();
  const message = outcome && t(advanceMessageKey(outcome));
  return (
    <ActionPanel
      id="advance-clock"
      {...(headingLevel && { headingLevel })}
      title={t("reminders.advance.title")}
      source="scripted"
      text={t("reminders.advance.text")}
      actions={[{
        id: "advance",
        label: t("reminders.advance.button"),
        disabled: pending,
        onClick: () => startTransition(async () => setOutcome(await advanceDemoClock())),
      }]}
      {...(message && (outcome.status === "error" ? { error: message } : { status: message }))}
    />
  );
}
