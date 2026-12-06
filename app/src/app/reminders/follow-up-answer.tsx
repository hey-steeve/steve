"use client";

import { useState, useTransition } from "react";
import { useT } from "../../i18n";
import { ActionPanel } from "../../ui/organisms";
import { answerFollowUp } from "./actions";

type State = "upcoming" | "awaiting-answer" | "done" | "not-done";

export function FollowUpAnswer({ id, notificationId, initial, source }: {
  id: string;
  notificationId: string | undefined;
  initial: State;
  source: "live" | "scripted";
}) {
  const t = useT();
  const [state, setState] = useState<State>(initial);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function answer(value: "done" | "not-done") {
    setFailed(false);
    startTransition(async () => {
      const outcome = await answerFollowUp(notificationId, value);
      if (outcome.status === "answered") setState(outcome.followUp);
      else setFailed(true);
    });
  }

  const asking = state === "awaiting-answer" && notificationId !== undefined;
  const text = {
    upcoming: t("reminders.followUp.upcoming"),
    "awaiting-answer": t("reminders.followUp.question"),
    done: t("reminders.followUp.done"),
    "not-done": t("reminders.followUp.notDone"),
  }[state];
  return (
    <ActionPanel
      id={id}
      title={t("reminders.followUp.title")}
      source={source}
      text={text}
      actions={asking ? [
        { id: "done", label: t("reminders.followUp.yes"), disabled: pending, onClick: () => answer("done") },
        { id: "not-done", label: t("reminders.followUp.no"), variant: "secondary", disabled: pending, onClick: () => answer("not-done") },
      ] : []}
      {...(failed && { error: t("reminders.followUp.error") })}
    />
  );
}
