import { notFound } from "next/navigation";
import { getT } from "../../i18n/server";
import { Avatar, BigNumber, Button, CardSurface, Heading, Icon, IconChip, ProvenanceTag, Skeleton, Tag, Text, TimePill } from "../../ui/atoms";
import { BookingHealthDemos } from "./booking-health-demos";
import { ChatOrganismDemos } from "./chat-organism-demos";
import { galleryEnabled } from "./gallery-enabled";
import { ConfirmationDocumentsDemos } from "./confirmation-documents-demos";
import { MoleculeDemos } from "./molecule-demos";
import { OrganismDemos } from "./organism-demos";
import { TemplateDemos } from "./template-demos";

export const dynamic = "force-dynamic";

const headingLevels = [3, 4, 5, 6] as const;
const iconNames = [
  "home", "calendar", "folder", "mail", "phone", "search", "chevron-right", "chevron-left",
  "arrow-right", "trophy", "bell", "clock", "info", "mic", "mic-off", "transcript", "plus",
] as const;
const mascotAvatar = "/mascot/pfp-lavender-profile.webp";

export default async function GalleryPage() {
  if (!galleryEnabled(process.env["NODE_ENV"], process.env["STEVE_UI_GALLERY"])) notFound();
  const t = await getT();

  return (
    <main className="ui-gallery" data-ui-preview="atoms/Heading">
      <Heading level={1}>{t("gallery.title")}</Heading>
      <CardSurface>
        <Heading level={2}>{t("gallery.typography")}</Heading>
        {headingLevels.map((level) => (
          <Heading key={level} level={level}>{t(`gallery.heading.${level}`)}</Heading>
        ))}
        <div className="ui-gallery-stack" data-ui-preview="atoms/Text">
          <Text variant="body">{t("gallery.text.body")}</Text>
          <Text variant="caption">{t("gallery.text.caption")}</Text>
          <Text variant="label">{t("gallery.text.label")}</Text>
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.number")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/BigNumber">
          <BigNumber value={2} caption={t("gallery.number.caption")} />
          <BigNumber value={7} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.icons")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/Icon">
          {iconNames.map((name) => (
            <Icon key={name} name={name} label={t(`gallery.icon.${name}`)} />
          ))}
        </div>
        <div className="ui-gallery-row" data-ui-preview="atoms/IconChip">
          <IconChip name="folder" tone="lavender" label={t("gallery.icon.folder")} />
          <IconChip name="mail" tone="peach" label={t("gallery.icon.mail")} />
          <IconChip name="phone" tone="mint" label={t("gallery.icon.phone")} />
        </div>
      </CardSurface>
      <div data-ui-preview="atoms/CardSurface">
        <CardSurface>
          <Heading level={2}>{t("gallery.surfaces")}</Heading>
          <div className="ui-gallery-stack" data-ui-preview="atoms/Skeleton">
            <Text variant="caption">{t("gallery.skeleton")}</Text>
            <Skeleton />
          </div>
        </CardSurface>
      </div>
      <CardSurface>
        <Heading level={2}>{t("gallery.buttons")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/Button">
          <Button leadingIcon="calendar">{t("gallery.button.schedule")}</Button>
          <Button variant="secondary" trailingIcon="arrow-right">{t("gallery.button.agenda")}</Button>
          <Button variant="secondary" aria-pressed={true}>{t("gallery.button.favorite")}</Button>
          <Button disabled>{t("gallery.button.unavailable")}</Button>
          <Button loading>{t("gallery.button.save")}</Button>
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.avatars")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/Avatar">
          <Avatar size="sm" src={mascotAvatar} alt="" />
          <Avatar size="md" src={mascotAvatar} alt={t("gallery.avatar.mascot")} />
          <Avatar size="lg" src={mascotAvatar} alt="" />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.tags")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/Tag">
          <Tag>{t("gallery.tag.upcoming")}</Tag>
          <Tag tone="lavender">{t("gallery.tag.confirmed")}</Tag>
          <Tag tone="peach">{t("gallery.tag.toCheck")}</Tag>
          <Tag tone="mint">{t("gallery.tag.available")}</Tag>
          <Tag variant="demo" />
        </div>
        <div className="ui-gallery-row" data-ui-preview="atoms/ProvenanceTag">
          <ProvenanceTag source="scripted" />
          <ProvenanceTag source="live" />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.times")}</Heading>
        <div className="ui-gallery-row" data-ui-preview="atoms/TimePill">
          <TimePill time={t("gallery.time.morning")} />
          <TimePill variant="soft" date={t("gallery.time.date")} time={t("gallery.time.morning")} />
        </div>
      </CardSurface>
      <MoleculeDemos />
      <OrganismDemos />
      <ConfirmationDocumentsDemos />
      <ChatOrganismDemos />
      <BookingHealthDemos t={t} />
      <TemplateDemos />
    </main>
  );
}
