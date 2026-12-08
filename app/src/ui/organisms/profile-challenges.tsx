import { CardSurface, Heading, Icon, Tag, Text } from "../atoms";

type ChallengeRow = { id: string; title: string; team: string };

type ProfileChallengesProps = {
  title: string;
  completed: number;
  streak: string;
  berries: number | null;
  labels: { completed: string; streak: string; berries: string; ongoing: string };
  ongoing: readonly ChallengeRow[];
  history: readonly (ChallengeRow & { berries: number })[];
};

export function ProfileChallenges({ title, completed, streak, berries, labels, ongoing, history }: ProfileChallengesProps) {
  const locked = berries === null ? true : undefined;

  return (
    <section className="ui-profile-challenges" aria-label={title}>
      <CardSurface>
        <Heading level={2}>{title}</Heading>
        <ul className="ui-profile-challenges__stats">
          <li><strong>{completed}</strong><Text variant="caption">{labels.completed}</Text></li>
          <li><strong>{streak}</strong><Text variant="caption">{labels.streak}</Text></li>
          <li data-locked={locked}>
            <strong>
              {locked ? <Icon name="lock" /> : <span className="ui-profile-challenges__berry" aria-hidden="true" />}
              {berries ?? "—"}
            </strong>
            <Text variant="caption">{labels.berries}</Text>
          </li>
        </ul>
        <ul className="ui-profile-challenges__list">
          {ongoing.map(({ id, title, team }) => (
            <li key={id}>
              <Text>{title} · {team}</Text>
              <Tag tone="peach">{labels.ongoing}</Tag>
            </li>
          ))}
          {history.map(({ id, title, team, berries }) => (
            <li key={id}>
              <Text>{title} · {team}</Text>
              <span className="ui-profile-challenges__earned" data-locked={locked}>+{berries}</span>
            </li>
          ))}
        </ul>
      </CardSurface>
    </section>
  );
}
