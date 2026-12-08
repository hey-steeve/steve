import { CardSurface, Tag, Text } from "../atoms";

type ChallengeHistoryProps = {
  label: string;
  items: readonly { id: string; title: string; detail: string; earned: number }[];
  locked: boolean;
};

export function ChallengeHistory({ label, items, locked }: ChallengeHistoryProps) {
  return (
    <section className="ui-challenge-history" aria-label={label}>
      <CardSurface>
        <ul className="ui-challenge-history__list" role="list">
          {items.map(({ id, title, detail, earned }) => (
            <li key={id}>
              <span className="ui-challenge-history__check" aria-hidden="true">✓</span>
              <span className="ui-challenge-history__copy">
                <Text variant="label">{title}</Text>
                <Text variant="caption">{detail}</Text>
              </span>
              <span data-locked={locked ? "" : undefined}><Tag tone={locked ? "neutral" : "peach"}>+{earned}</Tag></span>
            </li>
          ))}
        </ul>
      </CardSurface>
    </section>
  );
}
