import { useId, type ReactNode } from "react";
import { Button, CardSurface, Heading, Icon, Tag, Text } from "../atoms";

type Person = { id: string; name: string; avatar: ReactNode };
type FriendChallenge = {
  id: string;
  title: string;
  detail: string;
  status: string;
  ongoing: boolean;
  join?: { label: string; onClick: () => void };
};
type Friend = Person & { summary: string; challenges: readonly FriendChallenge[]; removeLabel: string };
type ChallengeFriendsProps = {
  title: string;
  adding: boolean;
  query: string;
  openId: string | null;
  people: readonly (Person & { city: string; addLabel: string })[];
  friends: readonly Friend[];
  labels: {
    openSearch: string; close: string; search: string; placeholder: string; add: string;
    noMatch: string; empty: string; joined: string; join: string;
  };
  onToggleAdd: () => void;
  onQueryChange: (value: string) => void;
  onAdd: (id: string) => void;
  onToggleFriend: (id: string) => void;
  onRemove: (id: string) => void;
};

export function ChallengeFriends({
  title, adding, query, openId, people, friends, labels, onToggleAdd, onQueryChange, onAdd, onToggleFriend, onRemove,
}: ChallengeFriendsProps) {
  const id = useId();
  const searchId = `${id}-search`;
  const detailId = `${id}-detail`;

  return (
    <div className="ui-challenge-friends">
      <section aria-label={title}>
        <CardSurface>
          <div className="ui-challenge-friends__row">
            <Heading level={2}>{title}</Heading>
            <Button variant="secondary" aria-expanded={adding} aria-controls={adding ? searchId : undefined} onClick={onToggleAdd}>
              {adding ? labels.close : labels.openSearch}
            </Button>
          </div>
          {adding && (
            <div id={searchId} className="ui-challenge-friends__search">
              <input value={query} placeholder={labels.placeholder} aria-label={labels.search}
                onChange={(event) => onQueryChange(event.currentTarget.value)} />
              {people.length === 0 ? <Text variant="caption">{labels.noMatch}</Text> : (
                <ul role="list">
                  {people.map(({ id, name, city, avatar, addLabel }) => (
                    <li key={id} className="ui-challenge-friends__row">
                      <span aria-hidden="true">{avatar}</span>
                      <span className="ui-challenge-friends__copy">
                        <Text variant="label">{name}</Text>
                        <Text variant="caption">{city}</Text>
                      </span>
                      <Button aria-label={addLabel} onClick={() => onAdd(id)}>{labels.add}</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </CardSurface>
      </section>
      {friends.length === 0 ? (
        <p className="ui-challenge-friends__empty"><Text variant="caption">{labels.empty}</Text></p>
      ) : (
        <ul role="list">
          {friends.map(({ id, name, avatar, summary, challenges, removeLabel }) => (
            <li key={id}>
              <CardSurface>
                <button className="ui-challenge-friends__head" type="button" aria-expanded={openId === id}
                  aria-controls={openId === id ? detailId : undefined} onClick={() => onToggleFriend(id)}>
                  <span aria-hidden="true">{avatar}</span>
                  <span className="ui-challenge-friends__copy">
                    <Text variant="label">{name}</Text>
                    <Text variant="caption">{summary}</Text>
                  </span>
                  <Icon name="chevron-right" />
                </button>
                {openId === id && (
                  <div id={detailId} className="ui-challenge-friends__detail">
                    {challenges.map(({ id: challengeId, title, detail, ongoing, status, join }) => (
                      <div key={challengeId} className="ui-challenge-friends__challenge ui-challenge-friends__row">
                        <span className="ui-challenge-friends__copy">
                          <Tag tone={ongoing ? "peach" : "lavender"}>{status}</Tag>
                          <Text variant="label">{title}</Text>
                          <Text variant="caption">{detail}</Text>
                        </span>
                        {join
                          ? <Button aria-label={join.label} onClick={join.onClick}>{labels.join}</Button>
                          : <Tag tone="mint">{labels.joined}</Tag>}
                      </div>
                    ))}
                    <Button variant="secondary" onClick={() => onRemove(id)}>{removeLabel}</Button>
                  </div>
                )}
              </CardSurface>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
