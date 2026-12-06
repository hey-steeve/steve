import { getLocale, getT } from "../../i18n/server";
import { parisDay, readAgendaView } from "../../server/agenda/agenda-read.ts";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { AppointmentList } from "../../ui/organisms";
import { CalendarActions } from "../../ui/organisms/calendar-actions";
import { TabTemplate } from "../../ui/templates";
import { AppNav } from "../app-nav";
import type { AgendaData } from "./agenda-data";
import { agendaWeek } from "./agenda-view";
import { AgendaExports, AgendaWeek, AgendaWeekStrip } from "./agenda-week";

export const dynamic = "force-dynamic";

const emptyData = (): AgendaData => ({
  appointments: [],
  reminders: [],
  initialDay: parisDay(new Date()),
  calendarSync: { source: "scripted", state: "not-connected" },
});

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const [t, locale, { week }] = await Promise.all([getT(), getLocale(), searchParams]);
  let data: AgendaData;
  let today: string;
  try {
    const runtime = getDemoRuntime();
    const [view, now] = await Promise.all([readAgendaView(runtime), runtime.now()]);
    data = view;
    today = parisDay(now);
  } catch {
    data = emptyData();
    today = data.initialDay;
  }
  const view = agendaWeek(data, locale, today, week);
  const sheetLabel = t("agenda.appointments");

  return (
    <main className="ui-week-layout">
      <AgendaWeek key={view.selectedDay} initialDay={view.selectedDay}>
        <TabTemplate hero={{
          title: t("agenda.title"),
          date: view.range,
          bigNumber: view.total,
          children: <AgendaWeekStrip days={view.days} previousWeek={view.previousWeek} nextWeek={view.nextWeek} />,
        }} sheetLabel={sheetLabel} nav={<AppNav current="/agenda" />}>
          <h2 className="ui-heading">{sheetLabel}</h2>
          <AppointmentList headingLevel={3} groups={view.groups} empty={{
            icon: "calendar",
            title: t("agenda.empty.title"),
            description: t("agenda.empty.description"),
          }} />
          <AgendaExports appointments={view.groups.flatMap(({ appointments }) => appointments.map(({ id, title }) => ({ id, title })))} />
          <CalendarActions
            book={{ href: "/booking", title: t("agenda.book.title"), subtitle: t("agenda.book.subtitle") }}
            reminders={{ href: "/reminders", title: t("reminders.link.title"), subtitle: t("reminders.link.subtitle") }}
            sync={{ id: "calendar-sync", label: t(`agenda.calendarSync.${data.calendarSync.state}`), source: data.calendarSync.source }}
          />
        </TabTemplate>
      </AgendaWeek>
    </main>
  );
}
