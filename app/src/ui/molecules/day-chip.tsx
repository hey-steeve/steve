import { Text } from "../atoms";

type DayChipProps = {
  weekday: string;
  day: string;
  selected?: boolean;
  onSelect?: () => void;
};

export function DayChip({ weekday, day, selected = false, onSelect }: DayChipProps) {
  return (
    <button className="ui-day-chip" type="button" aria-pressed={selected} onClick={onSelect}>
      <Text variant="caption">{weekday}</Text>{" "}
      <span className="ui-day-chip__number">{day}</span>
    </button>
  );
}
