import { headerAvatarSrc, heroSrc } from "../chat/faces";
import type { CatalogKey, Locale } from "../i18n";
import { AppointmentList, CardGrid } from "../ui/organisms";
import { TabTemplate } from "../ui/templates";
import { AppNav } from "./app-nav";
import type { HomeCount, HomeData } from "./home-data";

type HomeScreenProps = {
  data: HomeData;
  firstName?: string;
  locale: Locale;
  t: (key: CatalogKey) => string;
};

const timeZone = "Europe/Paris";

export function HomeScreen({ data, firstName, locale, t }: HomeScreenProps) {
  const { today, week, next, documents, inbox } = data;
  const name = firstName?.trim() ?? "";
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone });
  const shortDate = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });
  const formatCount = new Intl.NumberFormat(locale).format;
  const appointment = next.status === "ok" ? next.appointment : null;
  const nextCard = appointment && {
    id: appointment.id,
    source: appointment.source,
    title: appointment.practitionerName,
    subtitle: appointment.location.kind === "physical"
      ? appointment.location.address
      : appointment.location.label?.trim() || t("home.next.remote"),
    date: capitalize(shortDate.format(new Date(appointment.startsAt)), locale),
    time: time.format(new Date(appointment.startsAt)),
  };

  function countCaption(section: "documents" | "inbox", result: HomeCount) {
    if (result.status === "error") return t(`home.${section}.error`);
    if (result.count === 0) return t(section === "documents" ? "documents.empty.title" : "home.inbox.empty");
    return t(`home.${section}.${result.count === 1 ? "one" : "many"}`).replace("{count}", formatCount(result.count));
  }

  return (
    <main className="ui-tab-screen">
      <div className="ui-tab-screen__status-bar" aria-hidden="true" />
      <TabTemplate
        hero={{
          title: t("home.greeting").replace("{name}", () => name).trim(),
          date: capitalize(date.format(new Date(`${today}T12:00:00Z`)), locale),
          bigNumber: week.status === "ok" ? {
            value: formatCount(week.count),
            caption: t(week.count === 1 ? "home.week.one" : "home.week.many"),
          } : { caption: t("home.week.error") },
          action: <a href="/agenda">{t("home.openAgenda")}<span aria-hidden="true">→</span></a>,
          avatarLink: { href: "/profile", label: t("nav.profile"), src: headerAvatarSrc },
          mascot: <img src={heroSrc} alt="" width={1459} height={1078} />,
        }}
        nav={<AppNav current="/" />}
      >
        <AppointmentList
          title={t("home.next.title")}
          groups={nextCard ? [{ id: nextCard.id, heading: "", appointments: [nextCard] }] : []}
          empty={next.status === "error"
            ? { icon: "info", title: t("home.next.error") }
            : { icon: "calendar", title: t("home.next.empty") }}
        />
        <CardGrid cards={[
          { href: "/documents", icon: "folder", tone: "lavender", title: t("nav.documents"), caption: countCaption("documents", documents) },
          {
            href: "/inbox", icon: "mail", tone: "peach", title: t("inbox.title"), caption: countCaption("inbox", inbox),
            ...(inbox.status === "ok" && inbox.count > 0 && { badge: formatCount(inbox.count) }),
          },
        ]} rows={[
          { href: "/booking", icon: "phone", tone: "mint", title: t("home.booking.title"), subtitle: t("home.booking.subtitle") },
          { href: "/reminders", icon: "bell", tone: "lavender", title: t("reminders.link.title"), subtitle: t("reminders.link.subtitle") },
          { href: "/health", icon: "clock", tone: "mint", title: t("health.title"), subtitle: t("home.health.subtitle") },
        ]} />
      </TabTemplate>
    </main>
  );
}

function capitalize(value: string, locale: Locale) {
  return value.replace(/^./u, (initial) => initial.toLocaleUpperCase(locale));
}
