"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { useLocale, useT, type CatalogKey } from "../../i18n";
import { dateTimeLocales, type Locale } from "../../i18n/config";
import { ConfirmationCard } from "../../ui/organisms";
import { ignoreConfirmation, validateConfirmation } from "./actions";
import type { InboxPendingItem } from "./inbox-data";

type PendingReason = NonNullable<InboxPendingItem["reason"]>;
import type { InboxOutcome } from "./outcome";

/** Exhaustive: a new pending reason fails to compile until it has a message. */
export const reasonKeys: Record<PendingReason, CatalogKey> = {
  "missing-location": "inbox.reason.missing-location",
  "missing-practitioner": "inbox.reason.missing-practitioner",
  "ambiguous-practitioner-time": "inbox.reason.ambiguous-practitioner-time",
  "ambiguous-reference": "inbox.reason.ambiguous-reference",
  "time-mismatch": "inbox.reason.time-mismatch",
  "practitioner-mismatch": "inbox.reason.practitioner-mismatch",
  "log-failed": "inbox.reason.log-failed",
};

export function formatWhen(iso: string, locale: Locale): string {
  const tag = dateTimeLocales[locale];
  const date = new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(new Date(iso));
  const time = new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(iso));
  return `${date} · ${time}`;
}

type Settled = Exclude<InboxOutcome, { status: "still-pending" | "error" }>;

function PendingCard({ item, onSettled }: { item: InboxPendingItem; onSettled: (id: string, outcome: Settled) => void }) {
  const t = useT();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Extract<InboxOutcome, { status: "still-pending" | "error" }> | undefined>();
  const reason = result?.status === "still-pending" ? result.reason : item.reason;

  function run(action: (id: string) => Promise<InboxOutcome>) {
    start(async () => {
      const outcome = await action(item.id).catch((): InboxOutcome => ({ status: "error" }));
      if (outcome.status === "still-pending" || outcome.status === "error") setResult(outcome);
      else onSettled(item.id, outcome);
    });
  }

  return (
    <>
      <ConfirmationCard
        id={item.id}
        source={item.source}
        status={t("inbox.status")}
        name={item.practitionerName ?? t("inbox.practitioner.unknown")}
        proposed={{ label: t("inbox.proposed"), value: formatWhen(item.startsAt, locale) }}
        {...(reason === undefined ? {} : { reason: t(reasonKeys[reason]) })}
        {...(item.linked === undefined ? {} : {
          linked: { label: t("inbox.linked"), title: item.linked.practitionerName, when: formatWhen(item.linked.startsAt, locale) },
        })}
        note={t("inbox.note")}
        confirmLabel={t("inbox.validate")}
        declineLabel={t("inbox.ignore")}
        actionsLabel={t("inbox.actions")}
        headingLevel={3}
        loading={pending}
        disabled={pending}
        onConfirm={() => run(validateConfirmation)}
        onDecline={() => run(ignoreConfirmation)}
      />
      {result?.status === "still-pending" && <p role="status">{t("inbox.stillPending")}</p>}
      {result?.status === "error" && <p role="alert">{t("inbox.error")}</p>}
    </>
  );
}

/** Stays mounted when the last item leaves, so the settled lines survive revalidation. */
export function InboxList({ items, empty }: { items: readonly InboxPendingItem[]; empty: ReactNode }) {
  const t = useT();
  const [settled, setSettled] = useState<Readonly<Record<string, Settled>>>({});
  const settle = (id: string, outcome: Settled) => setSettled((all) => ({ ...all, [id]: outcome }));
  const messages: Record<Settled["status"], CatalogKey> = {
    validated: "inbox.validated",
    ignored: "inbox.ignored",
    gone: "inbox.gone",
  };
  const visible = items.filter((item) => settled[item.id] === undefined);
  return (
    <div>
      {visible.length === 0 && Object.keys(settled).length === 0 && empty}
      {visible.map((item) => (
        <PendingCard key={item.id} item={item} onSettled={settle} />
      ))}
      {Object.entries(settled).map(([id, outcome]) => (
        <p key={id} role="status">
          {t(messages[outcome.status])}{" "}
          {outcome.status === "validated" && <Link className="ui-button ui-button--secondary" href="/agenda">{t("inbox.agendaLink")}</Link>}
        </p>
      ))}
    </div>
  );
}
