"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useT } from "../../i18n";
import { CardSurface, Heading } from "../../ui/atoms";
import { ConfirmationActions, DayChip, EmptyState, ListRow, SearchField, StatCard, AppointmentCard, ReminderLine } from "../../ui/molecules";
import { agendaAppointments } from "./agenda-fixtures";

function demoAction() {}

function DemoSection({ title, children, className = "ui-gallery-stack", ...preview }: {
  title: string; children: ReactNode; className?: string; "data-ui-preview": string;
}) {
  return (
    <CardSurface>
      <Heading level={2}>{title}</Heading>
      <div className={className} {...preview}>{children}</div>
    </CardSurface>
  );
}

export function MoleculeDemos() {
  const t = useT();
  const [selectedDay, setSelectedDay] = useState(7);
  const [query, setQuery] = useState("");
  const [filledQuery, setFilledQuery] = useState<string>();
  const empty = { icon: "folder", level: 3, title: t("gallery.empty.title"), description: t("gallery.empty.description") } as const;
  const search = { label: t("gallery.icon.search"), clearLabel: t("gallery.search.clear") };
  const actions = {
    confirmLabel: t("gallery.confirm.confirm"), declineLabel: t("gallery.confirm.decline"),
    onConfirm: demoAction, onDecline: demoAction,
  };
  const [scripted, live] = agendaAppointments(t, useLocale());

  return (
    <>
      <DemoSection title={t("gallery.days")} className="ui-gallery-row" data-ui-preview="molecules/DayChip">
        <DayChip weekday={t("gallery.day.monday")} day={String(7)} selected={selectedDay === 7} onSelect={() => setSelectedDay(7)} />
        <DayChip weekday={t("gallery.day.tuesday")} day={String(8)} selected={selectedDay === 8} onSelect={() => setSelectedDay(8)} />
      </DemoSection>
      <DemoSection title={t("gallery.stats")} className="ui-gallery-row" data-ui-preview="molecules/StatCard">
        <StatCard icon="folder" tone="lavender" title={t("gallery.stat.documents")} caption={t("gallery.stat.documentsCaption")} />
        <StatCard icon="mail" tone="peach" title={t("gallery.stat.inbox")} caption={t("gallery.stat.inboxCaption")} />
        <StatCard icon="folder" tone="mint" title={t("gallery.stat.documents")} caption={t("gallery.stat.documentsCaption")} />
      </DemoSection>
      <DemoSection title={t("gallery.listRows")} data-ui-preview="molecules/ListRow">
        <ListRow icon="phone" tone="mint" title={t("gallery.listRow.book")} subtitle={t("gallery.listRow.subtitle")} onClick={demoAction} />
        <ListRow icon="mail" tone="lavender" title={t("gallery.stat.inbox")} />
      </DemoSection>
      <DemoSection title={t("gallery.emptyStates")} className="ui-gallery-row" data-ui-preview="molecules/EmptyState">
        <EmptyState {...empty} actionLabel={t("gallery.empty.action")} onAction={demoAction} />
        <EmptyState {...empty} />
      </DemoSection>
      <DemoSection title={t("gallery.searchFields")} data-ui-preview="molecules/SearchField">
        <SearchField {...search} value={query} onChange={setQuery} />
        <SearchField {...search} value={filledQuery ?? t("gallery.search.example")} onChange={setFilledQuery} />
      </DemoSection>
      <DemoSection title={t("gallery.confirmations")} data-ui-preview="molecules/ConfirmationActions">
        <ConfirmationActions {...actions} />
        <ConfirmationActions {...actions} loading />
        <ConfirmationActions {...actions} disabled />
      </DemoSection>
      <DemoSection title={t("gallery.agenda.reminder")} data-ui-preview="molecules/ReminderLine">
        <ReminderLine {...scripted.reminder} />
      </DemoSection>
      <DemoSection title={t("gallery.agenda.card")} data-ui-preview="molecules/AppointmentCard">
        <AppointmentCard {...scripted} date={t("gallery.time.date")} headingLevel={3} />
        <AppointmentCard {...live} headingLevel={3} />
        <AppointmentCard id="minimal" source="live" title={live.title} time={live.time} />
      </DemoSection>
    </>
  );
}
