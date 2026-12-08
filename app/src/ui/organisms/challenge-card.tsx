import type { ReactNode } from "react";
import { Button, CardSurface, Heading, Icon, Tag, Text } from "../atoms";

type ChallengeCardProps = {
  label: string;
  title: string;
  detail: string;
  progressLabel: string;
  daysLabel: string;
  days: readonly string[];
  currentDay: number;
  teamLabel?: string | undefined;
  avatars: ReactNode;
  reward: { kind: "prize" | "premium" | "private"; label: string; glyph?: ReactNode };
  leaveLabel: string;
  onLeave: () => void;
};

export function ChallengeCard({
  label, title, detail, progressLabel, daysLabel, days, currentDay, teamLabel, avatars, reward, leaveLabel, onLeave,
}: ChallengeCardProps) {
  return (
    <section className="ui-challenge-card" aria-label={label}>
      <CardSurface>
        <div className="ui-challenge-card__row">
          <Tag tone={currentDay > 0 ? "peach" : "lavender"}>{progressLabel}</Tag>
          {teamLabel && <Tag tone="peach">{teamLabel}</Tag>}
        </div>
        <div className="ui-challenge-card__row">
          <div>
            <Heading level={2}>{title}</Heading>
            <Text variant="caption">{detail}</Text>
          </div>
          {avatars}
        </div>
        <ol className="ui-challenge-card__days" role="list" aria-label={daysLabel}>
          {days.map((dayLabel, index) => {
            const day = index + 1;
            const today = day === currentDay;
            return (
              <li key={day} aria-current={today ? "step" : undefined}
                data-state={today ? "today" : day < currentDay ? "done" : undefined}>
                {dayLabel}
              </li>
            );
          })}
        </ol>
        <div className="ui-challenge-card__row">
          {reward.kind === "premium" ? <Tag><Icon name="lock" />{reward.label}</Tag> : (
            <span className="ui-challenge-card__reward">
              {reward.glyph}
              <Text variant={reward.kind === "prize" ? "label" : "caption"}>{reward.label}</Text>
            </span>
          )}
          <Button variant="secondary" onClick={onLeave}>{leaveLabel}</Button>
        </div>
      </CardSurface>
    </section>
  );
}
