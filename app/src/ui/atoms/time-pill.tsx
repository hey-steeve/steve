type TimePillProps = {
  time: string;
  date?: string;
  variant?: "solid" | "soft";
};

export function TimePill({ time, date, variant = "solid" }: TimePillProps) {
  return (
    <span className={`ui-time-pill ui-time-pill--${variant}`}>
      {date?.trim() && <span className="ui-time-pill__date">{date}</span>}
      <span>{time}</span>
    </span>
  );
}
