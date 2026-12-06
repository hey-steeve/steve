"use client";

import { useT } from "../../i18n";
import { Avatar, Button, CardSurface, Heading, Icon, IconChip, Text, TimePill } from "../../ui/atoms";
import { ConfirmationActions, ListRow, StatCard } from "../../ui/molecules";
import { CardGrid, CardGridItem, PillNav } from "../../ui/organisms";
import { DetailTemplate, FlowTemplate, TabTemplate } from "../../ui/templates";

const items = [
  { id: "home", href: "#template-home", icon: "home" },
  { id: "agenda", href: "#template-appointment", icon: "calendar" },
  { id: "documents", href: "#template-documents", icon: "folder" },
  { id: "challenges", href: "#gallery-nav-challenges", icon: "trophy" },
] as const;

function demoAction() {}

export function TemplateDemos() {
  const t = useT();
  const appointmentTitle = t("gallery.shell.appointment");
  const backLabel = t("gallery.template.back");
  const flowTitle = t("gallery.listRow.book");
  const appointment = (
    <CardSurface>
      <div className="ui-gallery-appointment">
        <IconChip name="calendar" />
        <div className="ui-gallery-stack">
          <Text variant="label">{t("gallery.shell.clinician")}</Text>
          <Text variant="caption">{t("gallery.shell.specialty")}</Text>
        </div>
        <TimePill variant="soft" date={t("gallery.time.date")} time={t("gallery.time.morning")} />
      </div>
    </CardSurface>
  );

  return (
    <section className="ui-gallery-stack ui-gallery-templates" id="templates">
      <Heading level={2}>{t("gallery.template.title")}</Heading>
      <section className="ui-gallery-stack">
        <Heading level={3}>{t("gallery.template.tab")}</Heading>
        <div className="ui-gallery-template-frame" id="template-home" data-ui-preview="templates/TabTemplate">
          <TabTemplate sheetLabel={appointmentTitle} nav={<PillNav items={items} center={{ href: "#gallery-nav-steve" }} active="home" />}
            hero={{
              title: t("gallery.hero.title"), headingLevel: 4, date: t("gallery.hero.date"),
              bigNumber: { value: String(2), caption: t("gallery.number.caption") },
              action: <a href="#template-appointment">{t("gallery.button.agenda")} <Icon name="arrow-right" /></a>,
              mascot: <img alt="" src="/mascot/bubbles-hd.webp" />,
              trailing: <Avatar alt="" src="/mascot/pfp-lavender-profile.webp" />,
            }}>
            <Heading level={4}>{appointmentTitle}</Heading>
            {appointment}
            <CardGrid>
              <StatCard icon="folder" tone="lavender" title={t("gallery.stat.documents")} caption={t("gallery.stat.documentsCaption")} />
              <StatCard icon="mail" tone="peach" title={t("gallery.stat.inbox")} caption={t("gallery.stat.inboxCaption")} />
              <CardGridItem span="full">
                <ListRow icon="phone" tone="mint" title={flowTitle} subtitle={t("gallery.listRow.subtitle")} onClick={demoAction} />
              </CardGridItem>
            </CardGrid>
          </TabTemplate>
        </div>
        <div className="ui-gallery-template-frame" id="template-documents">
          <TabTemplate nav={null} sheetLabel={t("gallery.stat.documents")}>
            <Heading level={4}>{t("gallery.empty.title")}</Heading>
            <Text>{t("gallery.empty.description")}</Text>
          </TabTemplate>
        </div>
      </section>
      <section className="ui-gallery-stack">
        <Heading level={3}>{t("gallery.template.detail")}</Heading>
        <div className="ui-gallery-template-frame" id="template-appointment" data-ui-preview="templates/DetailTemplate">
          <DetailTemplate title={appointmentTitle} headingLevel={4} backHref="#template-home" backLabel={backLabel}
            trailing={<Button variant="secondary">{t("gallery.template.edit")}</Button>}>
            {appointment}
          </DetailTemplate>
        </div>
        <div className="ui-gallery-template-frame">
          <DetailTemplate title={appointmentTitle} headingLevel={4} backHref="#template-home" backLabel={backLabel}>
            {appointment}
          </DetailTemplate>
        </div>
      </section>
      <section className="ui-gallery-stack">
        <Heading level={3}>{t("gallery.template.flow")}</Heading>
        <div className="ui-gallery-template-frame" id="template-step-1" data-ui-preview="templates/FlowTemplate">
          <FlowTemplate title={flowTitle} step={{ current: 1, total: 4, label: t("gallery.template.step.1") }}>
            <Text>{t("gallery.template.step.reason")}</Text>
          </FlowTemplate>
        </div>
        <div className="ui-gallery-template-frame" id="template-step-2">
          <FlowTemplate title={flowTitle} step={{ current: 2, total: 4, label: t("gallery.template.step.2") }}
            backHref="#template-step-1" backLabel={backLabel} actions={<Button>{t("gallery.template.continue")}</Button>}>
            <Text>{t("gallery.template.step.time")}</Text>
          </FlowTemplate>
        </div>
        <div className="ui-gallery-template-frame" id="template-step-4">
          <FlowTemplate title={flowTitle} step={{ current: 4, total: 4, label: t("gallery.template.step.4") }}
            backHref="#template-step-2" backLabel={backLabel} actions={<ConfirmationActions
              confirmLabel={t("gallery.confirm.confirm")} declineLabel={t("gallery.confirm.decline")}
              onConfirm={demoAction} onDecline={demoAction} />}>
            <Text>{t("gallery.template.step.review")}</Text>
          </FlowTemplate>
        </div>
      </section>
    </section>
  );
}
