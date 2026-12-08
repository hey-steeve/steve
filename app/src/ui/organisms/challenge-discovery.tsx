import type { ReactNode } from "react";
import { Button, CardSurface, Heading, Text } from "../atoms";

type CreateChallengeCardProps = {
  readonly title: string;
  readonly hint: string;
  readonly createLabel: string;
  readonly onCreate: () => void;
};

export function CreateChallengeCard({ title, hint, createLabel, onCreate }: CreateChallengeCardProps) {
  return (
    <section className="ui-challenge-create" aria-label={title}>
      <CardSurface>
        <div>
          <Heading level={2}>{title}</Heading>
          <Text variant="caption">{hint}</Text>
        </div>
        <Button onClick={onCreate}>{createLabel}</Button>
      </CardSurface>
    </section>
  );
}

type FindChallengeTeamCardProps = {
  readonly title: string;
  readonly hint: string;
  readonly glyph: ReactNode;
  readonly findTeamLabel: string;
  readonly onFindTeam?: (() => void) | undefined;
};

export function FindChallengeTeamCard({ title, hint, glyph, findTeamLabel, onFindTeam }: FindChallengeTeamCardProps) {
  return (
    <section className="ui-challenge-team" aria-label={title}>
      <CardSurface>
        <div className="ui-challenge-team__heading">
          {glyph}
          <Heading level={2}>{title}</Heading>
        </div>
        <Text>{hint}</Text>
        {onFindTeam && <Button variant="secondary" onClick={onFindTeam}>{findTeamLabel}</Button>}
      </CardSurface>
    </section>
  );
}

type PartnerChallenge = {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly logo: ReactNode;
  readonly berries: number;
  readonly teamsLabel: string;
  readonly joinAriaLabel: string;
  readonly friendLabel?: string | undefined;
};

type PartnerChallengeListProps = {
  readonly title: string;
  readonly challenges: readonly PartnerChallenge[];
  readonly berryGlyph: ReactNode;
  readonly berriesLocked: boolean;
  readonly emptyLabel: string;
  readonly joinLabel: string;
  readonly onJoin: (id: string) => void;
};

export function PartnerChallengeList({
  title, challenges, berryGlyph, berriesLocked, emptyLabel, joinLabel, onJoin,
}: PartnerChallengeListProps) {
  if (challenges.length === 0) {
    return <p className="ui-partner-challenges__empty"><Text variant="caption">{emptyLabel}</Text></p>;
  }

  return (
    <section className="ui-partner-challenges" aria-label={title}>
      <CardSurface>
        <Heading level={2}>{title}</Heading>
        <ul role="list">
          {challenges.map((challenge) => (
            <li key={challenge.id}>
              {challenge.logo}
              <div className="ui-partner-challenges__copy">
                <Text variant="label">{challenge.title}</Text>
                <Text variant="caption">{challenge.detail}</Text>
                <Text variant="caption">
                  <span className="ui-partner-challenges__berries" data-locked={berriesLocked ? "" : undefined}>
                    {berryGlyph}{challenge.berries}
                  </span>
                  {" · "}{challenge.teamsLabel}
                  {challenge.friendLabel === undefined ? null : ` · ${challenge.friendLabel}`}
                </Text>
              </div>
              <Button aria-label={challenge.joinAriaLabel} onClick={() => onJoin(challenge.id)}>{joinLabel}</Button>
            </li>
          ))}
        </ul>
      </CardSurface>
    </section>
  );
}
