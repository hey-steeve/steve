import type { ComponentProps } from "react";
import { Heading, Text } from "../atoms";
import { AppointmentCard, EmptyState, type AppointmentCardProps } from "../molecules";

type HeadingLevel = ComponentProps<typeof Heading>["level"];

type AppointmentListProps = {
  groups: readonly { id: string; heading: string; appointments: readonly AppointmentCardProps[] }[];
  label?: string;
  title?: string;
  empty?: Pick<ComponentProps<typeof EmptyState>, "icon" | "title" | "description">;
  headingLevel?: HeadingLevel;
};

const cardHeadingLevels: Record<HeadingLevel, HeadingLevel> = {
  1: 2,
  2: 3,
  3: 4,
  4: 5,
  5: 6,
  6: 6,
};

export function AppointmentList({ groups, label, title, empty, headingLevel = 2 }: AppointmentListProps) {
  const populated = groups.filter((group) => group.appointments.length > 0);
  const sectionTitle = title?.trim();
  if (!populated.length && !empty && !sectionTitle) return null;

  return (
    <section className="ui-appointment-list" aria-label={label?.trim() || sectionTitle || undefined}>
      {sectionTitle && <Heading level={headingLevel}>{sectionTitle}</Heading>}
      {populated.length ? populated.map(({ id, heading, appointments }) => (
        <div key={id} className="ui-appointment-list__group">
          {heading.trim() && <Heading level={headingLevel}><Text variant="label">{heading.trim()}</Text></Heading>}
          {appointments.map((appointment) => (
            <AppointmentCard
              key={appointment.id}
              {...appointment}
              headingLevel={appointment.headingLevel ?? cardHeadingLevels[headingLevel]}
            />
          ))}
        </div>
      )) : empty && <EmptyState {...empty} level={sectionTitle ? cardHeadingLevels[headingLevel] : headingLevel} />}
    </section>
  );
}
