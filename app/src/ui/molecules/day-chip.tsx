import { Text } from "../atoms";

type DayChipProps = {
  weekday: string;
  day: string;
  label?: string;
  marked?: boolean;
  selected?: boolean;
  onSelect?: () => void;
};

export function DayChip({ weekday, day, label, marked, selected = false, onSelect }: DayChipProps) {
  return (
    <button className="ui-day-chip" type="button" aria-label={label?.trim() || undefined} aria-pressed={selected} onClick={onSelect}>
      <Text variant="caption">{weekday}</Text>{" "}
      <span className="ui-day-chip__number">{day}</span>
      {marked && <span className="ui-day-chip__dot" aria-hidden="true" />}
    </button>
  );
}
