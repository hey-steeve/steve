import type { ComponentProps } from "react";
import { Heading, Text } from "../atoms";
import { AppointmentCard, EmptyState, type AppointmentCardProps } from "../molecules";

type AppointmentListProps = {
  groups: readonly { id: string; heading: string; appointments: readonly AppointmentCardProps[] }[];
  label?: string;
  empty?: Pick<ComponentProps<typeof EmptyState>, "icon" | "title" | "description">;
  headingLevel?: ComponentProps<typeof Heading>["level"];
};

export function AppointmentList({ groups, label, empty, headingLevel = 2 }: AppointmentListProps) {
  const populated = groups.filter((group) => group.appointments.length > 0);
  if (!populated.length && !empty) return null;

  return (
    <section className="ui-appointment-list" aria-label={label?.trim() || undefined}>
      {populated.length ? populated.map(({ id, heading, appointments }) => (
        <div key={id} className="ui-appointment-list__group">
          {heading.trim() && <Heading level={headingLevel}><Text variant="label">{heading.trim()}</Text></Heading>}
          {appointments.map((appointment) => <AppointmentCard key={appointment.id} {...appointment} />)}
        </div>
      )) : empty && <EmptyState {...empty} level={headingLevel} />}
    </section>
  );
}
