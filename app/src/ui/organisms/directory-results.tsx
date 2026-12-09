import type { ReactNode } from "react";
import { Button, Heading, Text } from "../atoms";

type DirectoryItem = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly address: string;
  readonly phone?: string | undefined;
  readonly bookingLink: ReactNode;
};

export function DirectoryResults({ label, specialty, place, items, source, refineLabel, onRefine }: {
  readonly label: string;
  readonly specialty: string;
  readonly place: string;
  readonly items: readonly DirectoryItem[];
  readonly source?: string | undefined;
  readonly refineLabel: string;
  readonly onRefine?: (() => void) | undefined;
}) {
  return (
    <>
      <section className="ui-directory-results" aria-label={label}>
        <Heading level={2}>{specialty}</Heading>
        <Text variant="caption">{place}</Text>
        {items.length > 0 && (
          <ul role="list">
            {items.map((item) => (
              <li key={item.id}>
                <details>
                  <summary>
                    <strong>{item.name}</strong>
                    <Text variant="caption">{item.description}</Text>
                  </summary>
                  <div className="ui-directory-results__details">
                    <p>{item.address}</p>
                    {item.phone && <p>{item.phone}</p>}
                    {item.bookingLink}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        {onRefine && <Button onClick={onRefine}>{refineLabel}</Button>}
      </section>
      {source !== undefined && <p className="ui-directory-results__source">{source}</p>}
    </>
  );
}
