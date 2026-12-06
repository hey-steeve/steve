"use client";

import { useT } from "../../i18n";
import { Avatar, CardSurface, Heading, Icon, IconChip, Text, TimePill } from "../../ui/atoms";
import { ListRow, StatCard } from "../../ui/molecules";
import { CardGrid, CardGridItem, HeroHeader, PillNav, Sheet } from "../../ui/organisms";

const mascotAvatar = "/mascot/pfp-lavender-profile.webp";
const items = [
  { id: "home", href: "#shell", icon: "home" },
  { id: "agenda", href: "#shell-agenda", icon: "calendar" },
  { id: "documents", href: "#gallery-nav-documents", icon: "folder" },
  { id: "challenges", href: "#gallery-nav-challenges", icon: "trophy" },
] as const;
const center = { href: "#gallery-nav-steve" };
const activeStates = ["home", "agenda", "steve", "documents", "challenges", undefined] as const;

function demoAction() {}

export function OrganismDemos() {
  const t = useT();
  const hero = {
    title: t("gallery.hero.title"),
    date: t("gallery.hero.date"),
    bigNumber: { value: String(2), caption: t("gallery.number.caption") },
    action: <a href="#shell-agenda">{t("gallery.button.agenda")} <Icon name="arrow-right" /></a>,
    mascot: <img alt="" src="/mascot/bubbles-hd.webp" />,
    trailing: <Avatar alt="" src={mascotAvatar} />,
  };
  const cards = (
    <CardGrid data-ui-preview="organisms/CardGridItem">
      <StatCard icon="folder" tone="lavender" title={t("gallery.stat.documents")} caption={t("gallery.stat.documentsCaption")} />
      <StatCard icon="mail" tone="peach" title={t("gallery.stat.inbox")} caption={t("gallery.stat.inboxCaption")} />
      <CardGridItem span="full">
        <ListRow icon="phone" tone="mint" title={t("gallery.listRow.book")} subtitle={t("gallery.listRow.subtitle")} onClick={demoAction} />
      </CardGridItem>
    </CardGrid>
  );

  return (
    <>
      <CardSurface>
        <Heading level={2}>{t("gallery.hero")}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/HeroHeader">
          <HeroHeader headingLevel={3} {...hero} />
          <HeroHeader headingLevel={3} title={hero.title} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.sheet")}</Heading>
        <div className="ui-gallery-stack ui-gallery-sheet" data-ui-preview="organisms/Sheet">
          <Sheet label={t("gallery.sheet.label")}><Text>{t("gallery.text.body")}</Text></Sheet>
          <Sheet><Text>{t("gallery.text.body")}</Text></Sheet>
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.pillNav")}</Heading>
        <div className="ui-gallery-pills">
          {activeStates.map((active) => (
            <div key={active ?? "none"} id={`gallery-nav-${active ?? "none"}`} data-ui-preview="organisms/PillNav">
              <PillNav items={items} center={center} active={active} />
            </div>
          ))}
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.cardGrid")}</Heading>
        <div data-ui-preview="organisms/CardGrid">{cards}</div>
      </CardSurface>
      <section className="ui-gallery-stack">
        <Heading level={2}>{t("gallery.shell")}</Heading>
        <div className="ui-gallery-shell" id="shell">
          <HeroHeader headingLevel={3} {...hero} />
          <Sheet label={t("gallery.shell.appointment")}>
            <div id="shell-agenda"><Heading level={3}>{t("gallery.shell.appointment")}</Heading></div>
            <CardSurface>
              <div className="ui-gallery-appointment">
                <IconChip name="calendar" />
                <div><Heading level={4}>{t("gallery.shell.clinician")}</Heading><Text variant="caption">{t("gallery.shell.specialty")}</Text></div>
                <TimePill variant="soft" date={t("gallery.time.date")} time={t("gallery.time.morning")} />
              </div>
            </CardSurface>
            {cards}
          </Sheet>
          <PillNav items={items} center={center} active="home" />
        </div>
      </section>
    </>
  );
}
