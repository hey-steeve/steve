import type { CatalogKey, Locale } from "../../i18n";
import type { AppointmentCardProps } from "../../ui/molecules";

export function agendaAppointments(t: (key: CatalogKey) => string, locale: Locale) {
  const label = t("gallery.agenda.reminder");
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "UTC" });
  return [
    {
      id: "general-practice", source: "scripted", headingLevel: 5,
      title: t("gallery.agenda.doctor"),
      subtitle: t("gallery.agenda.specialty"),
      detail: t("gallery.agenda.doctorAddress"),
      time: time.format(Date.UTC(2026, 11, 8, 9, 30)),
      reminder: { label, when: t("gallery.agenda.reminderToday") },
    },
    {
      id: "dental-practice", source: "live", headingLevel: 5,
      title: t("gallery.agenda.dentist"),
      detail: t("gallery.agenda.dentistAddress"),
      time: time.format(Date.UTC(2026, 11, 10, 14, 15)),
      reminder: { label, when: t("gallery.agenda.reminderWednesday") },
    },
  ] as const satisfies readonly AppointmentCardProps[];
}
