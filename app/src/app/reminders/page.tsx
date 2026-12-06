import { getLocale, getT } from "../../i18n/server";
import type { CatalogKey } from "../../i18n";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { readRemindersView } from "../../server/reminders/reminders-read.ts";
import type { ReminderItem, RemindersView } from "../../server/reminders/reminders-read.ts";
import { AppointmentList } from "../../ui/organisms";
import { DetailTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import { AdvanceClock } from "./advance-clock";
import { FollowUpAnswer } from "./follow-up-answer";
import { ReminderControls } from "./reminder-controls";
import { formatDay, formatTime, formatWhen } from "./reminder-schedule";

export const dynamic = "force-dynamic";

const statusKeys: Record<NonNullable<ReminderItem["reminder"]>["status"], CatalogKey> = {
  scheduled: "reminders.status.scheduled",
  sent: "reminders.status.sent",
};

export default async function RemindersPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  let view: RemindersView;
  try {
    view = await readRemindersView(getDemoRuntime());
  } catch {
    view = { status: "error" };
  }

  return (
    <main>
      <DetailTemplate title={t("reminders.title")} backHref="/agenda" backLabel={t("reminders.back")}>
        {view.status === "error" && <EmptyState icon="info" title={t("reminders.error")} />}
        {view.status === "ok" && view.items.length === 0 && (
          <EmptyState icon="bell" title={t("reminders.empty.title")} description={t("reminders.empty.description")} />
        )}
        {view.status === "ok" && view.items.map((item) => (
          <section key={item.appointmentId} aria-label={item.practitionerName}>
            <AppointmentList groups={[{
              id: item.appointmentId,
              heading: "",
              appointments: [{
                id: item.appointmentId,
                source: item.source,
                title: item.practitionerName,
                headingLevel: 2,
                date: formatDay(item.startsAt, locale),
                time: formatTime(item.startsAt, locale),
                ...(item.reminder && {
                  reminder: { label: `${t("reminders.line.label")} · ${t(statusKeys[item.reminder.status])}`, when: formatWhen(item.reminder.dueAt, locale) },
                }),
              }],
            }]} />
            <FollowUpAnswer
              key={`${item.followUp}-${item.doneQuestion?.notificationId}`}
              id={`follow-up-${item.appointmentId}`}
              notificationId={item.doneQuestion?.notificationId}
              initial={item.followUp}
              source={item.source}
            />
            {item.reminder?.status === "scheduled" && view.status === "ok" && (
              <ReminderControls
                key={`${item.reminder.status}-${item.reminder.dueAt}`}
                appointmentId={item.appointmentId}
                practitionerName={item.practitionerName}
                startsAt={item.startsAt}
                remindAt={item.reminder.dueAt}
                now={view.now}
              />
            )}
          </section>
        ))}
        {view.status === "ok" && view.items.length > 0 && <AdvanceClock headingLevel={2} />}
      </DetailTemplate>
    </main>
  );
}
