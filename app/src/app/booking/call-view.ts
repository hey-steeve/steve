import { alanAppStoreUrl } from "../../community/plan";
import { dateTimeLocales, type Locale } from "../../i18n/config";
import type { CatalogKey } from "../../i18n";
import type { BookSelectedOutcome } from "../../server/booking/book-practitioner";
import type { ActionLogTimelineItem } from "../../ui/organisms";


export type CallState = { kind: "pending" } | { kind: "done"; outcome: BookSelectedOutcome };
export type CallLink = { href: string; label: string; primary?: boolean };
export type CallView = {
  title: string;
  description?: string;
  icon: "info" | "phone" | "calendar";
  items: ActionLogTimelineItem[];
  links: CallLink[];
  retry: boolean;
  /** Set when the view comes from a scripted call: the result region tags it. */
  source?: "scripted";
};

const step = (id: string, title: string, actor: string, extra: Partial<ActionLogTimelineItem> = {}): ActionLogTimelineItem =>
  ({ id, source: "scripted", title, when: "", actor, ...extra });

const parisDay = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

/** Pure: outcome, translator and locale in; title, timeline rows and links out. */
export function callView(
  state: CallState,
  t: (key: CatalogKey) => string,
  locale: Locale,
  practitionerName: string,
  searchHref: string,
): CallView {
  const back: CallLink = { href: searchHref, label: t("booking.backToSearch") };
  const agenda: CallLink = { href: "/agenda", label: t("booking.result.agenda") };
  const actor = t("app.name");
  const failed = (title: string, links: CallLink[], scripted = false): CallView =>
    ({ title, icon: "info", items: [], links, retry: true, ...(scripted ? { source: "scripted" as const } : {}) });
  if (state.kind === "pending") {
    return { title: t("booking.call.progress.label"), icon: "phone", links: [], retry: false, source: "scripted", items: [
      step("calling", t("booking.call.progress.calling"), actor, { detail: practitionerName, icon: "phone" }),
      step("asking", t("booking.call.progress.asking"), actor, { icon: "calendar" }),
    ] };
  }
  const { outcome } = state;
  switch (outcome.kind) {
    case "confirmed": {
      const start = new Date(outcome.startsAt);
      const when = new Intl.DateTimeFormat(dateTimeLocales[locale], { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }).format(start);
      const day = parisDay(start);
      const planned = outcome.reminder === "planned";
      return {
        title: t("booking.result.confirmed.title"), description: `${outcome.practitionerName} · ${when}`, icon: "calendar", retry: false, source: "scripted",
        links: [{ ...agenda, href: `/agenda?week=${day}`, primary: true }, back],
        items: [
          step("placed", t("booking.result.step.placed"), actor, { detail: outcome.practitionerName, icon: "phone" }),
          step("slot", t("booking.result.step.slot"), actor, { icon: "clock" }),
          step("agenda", t("booking.result.step.agenda"), actor, { icon: "calendar" }),
          step("reminder", t("booking.result.step.reminder"), actor, { icon: "calendar", outcome: {
            status: planned ? "success" : "failure",
            label: t(planned ? "booking.result.reminder.planned" : "booking.result.reminder.failed") } }),
        ],
      };
    }
    case "refused": return failed(t("booking.result.refused.title"), [agenda, back], true);
    case "unavailable": return failed(t("booking.result.unavailable.title"), [agenda, back], true);
    case "failure": return failed(t("booking.result.failure.title"), [agenda, back], true);
    case "invalid": return failed(t("booking.result.invalid.title"), [back]);
    case "not-found": return failed(t("booking.notFound"), [back]);
    case "error": return failed(t(outcome.reason === "rate-limited" ? "booking.error.rateLimited" : "booking.error.unavailable"), [back]);
    case "locked": return { title: t("booking.result.locked.title"), icon: "info", items: [], retry: false,
      links: [{ href: alanAppStoreUrl, label: t("booking.result.locked.cta"), primary: true }, back] };
  }
}
