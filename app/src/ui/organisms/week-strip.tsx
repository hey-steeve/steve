import { DayChip } from "../molecules";

type WeekStripProps = {
  days: readonly { id: string; weekday: string; day: string; label: string; hasAppointments: boolean }[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  label?: string;
};

export function WeekStrip({ days, selectedId, onSelect, label }: WeekStripProps) {
  return (
    <ul className="ui-week-strip" role="list" aria-label={label?.trim() || undefined}>
      {days.map(({ id, weekday, day, label: dayLabel, hasAppointments }) => (
        <li key={id}>
          <DayChip
            weekday={weekday.trim()}
            day={day.trim()}
            label={dayLabel}
            marked={hasAppointments}
            selected={id === selectedId}
            {...(onSelect && { onSelect: () => onSelect(id) })}
          />
        </li>
      ))}
    </ul>
  );
}
