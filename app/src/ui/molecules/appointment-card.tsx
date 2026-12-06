import type { ComponentProps } from "react";
import { CardSurface, Heading, Icon, IconChip, ProvenanceTag, Text, TimePill } from "../atoms";

export function ReminderLine({ label, when }: { label: string; when: string }) {
  const schedule = when.trim();
  const caption = label.trim();
  if (!schedule) return null;

  return (
    <div className="ui-reminder-line">
      <Icon name="bell" />
      <Text variant="caption">
        {caption && <><strong>{caption}</strong>{" · "}</>}{schedule}
      </Text>
    </div>
  );
}

export type AppointmentCardProps = {
  id: string;
  source: ComponentProps<typeof ProvenanceTag>["source"];
  title: string;
  subtitle?: string;
  detail?: string;
  date?: string;
  time: string;
  icon?: ComponentProps<typeof IconChip>["name"];
  tone?: ComponentProps<typeof IconChip>["tone"];
  reminder?: ComponentProps<typeof ReminderLine>;
  headingLevel?: ComponentProps<typeof Heading>["level"];
};

export function AppointmentCard({
  id, source, title, subtitle, detail, date, time, icon = "calendar", tone, reminder, headingLevel = 3,
}: AppointmentCardProps) {
  const heading = title.trim();
  const caption = subtitle?.trim();
  const address = detail?.trim();
  const day = date?.trim();
  const displayTime = time.trim();

  return (
    <article className="ui-appointment-card" data-item-id={id}>
      <CardSurface>
        <div className="ui-appointment-card__main">
          <IconChip name={icon} {...(tone && { tone })} />
          <div className="ui-appointment-card__copy">
            {heading && <Heading level={headingLevel}>{heading}</Heading>}
            {caption && <Text variant="caption">{caption}</Text>}
            {address && <Text variant="caption">{address}</Text>}
          </div>
          <div className="ui-appointment-card__meta">
            {displayTime && <TimePill time={displayTime} {...(day && { date: day, variant: "soft" })} />}
            <ProvenanceTag source={source} />
          </div>
        </div>
        {reminder && <ReminderLine {...reminder} />}
      </CardSurface>
    </article>
  );
}
