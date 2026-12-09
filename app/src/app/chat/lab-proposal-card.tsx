"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { slotLabel } from "../../chat/demo-search";
import { useLocale, useT } from "../../i18n";
import { ActionPanel, ProposedSlot } from "../../ui/organisms";
import { acceptLabAppointment, type proposeLabAppointment } from "./lab-proposal";

export type LabProposal = Extract<Awaited<ReturnType<typeof proposeLabAppointment>>, { kind: "proposal" }>;

export function LabProposalCard({ proposal, disabled }: { proposal: LabProposal; disabled: boolean }) {
  const locale = useLocale();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [booking, setBooking] = useState<Awaited<ReturnType<typeof acceptLabAppointment>>>();
  const inFlight = useRef(false);

  if (booking?.kind === "confirmed") {
    return (
      <ProposedSlot
        label={t("chat.labProposal.confirmed")}
        when={slotLabel(booking, locale)}
        who={t("chat.slot.with").replace("{name}", booking.practitionerName)}
        source={booking.source}
        action={(
          <>
            <p>{t("chat.labProposal.where")}</p>
            <Link className="ui-button ui-button--secondary" href="/agenda">{t("nav.agenda")}</Link>
            <Link className="ui-button ui-button--secondary" href="/reminders">{t("reminders.title")}</Link>
          </>
        )}
      />
    );
  }

  return (
    <ActionPanel
      id={proposal.proposalId}
      title={proposal.text}
      source={proposal.source}
      actions={[{
        id: "accept",
        label: t("booking.title"),
        disabled: disabled || pending,
        onClick: () => {
          if (inFlight.current) return;
          inFlight.current = true;
          startTransition(async () => {
            let result: Awaited<ReturnType<typeof acceptLabAppointment>>;
            try {
              result = await acceptLabAppointment(proposal.proposalId);
            } catch {
              result = { kind: "error" };
            } finally {
              inFlight.current = false;
            }
            setBooking((current) => (current?.kind === "confirmed" ? current : result));
          });
        },
      }]}
      {...(booking === undefined ? {} : { error: t("common.error") })}
    />
  );
}
