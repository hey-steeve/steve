import type { ReactNode } from "react";
import { CardSurface, Heading, ProvenanceTag, Tag, Text } from "../atoms";

type ProfileMemoryProps = {
  title: string;
  description: string;
  mascot?: ReactNode;
  source: "scripted" | "live";
  facts: readonly { label: string; text: string }[];
  locked?: { label: string; description: string; tag: string } | undefined;
};

export function ProfileMemory({ title, description, mascot, source, facts, locked }: ProfileMemoryProps) {
  return (
    <section className="ui-profile-memory" aria-label={title}>
      <CardSurface>
        <header className="ui-profile-memory__header">
          {mascot}
          <div>
            <Heading level={2}>{title}</Heading>
            <Text variant="caption">{description}</Text>
            <div><ProvenanceTag source={source} /></div>
          </div>
        </header>
        <ul className="ui-profile-memory__facts">
          {facts.map(({ label, text }, index) => (
            <li key={index}><Text variant="label">{label}</Text><Text>{text}</Text></li>
          ))}
          {locked ? (
            <li data-locked>
              <div><Text variant="label">{locked.label}</Text> <Tag>{locked.tag}</Tag></div>
              <Text variant="caption">{locked.description}</Text>
            </li>
          ) : null}
        </ul>
      </CardSurface>
    </section>
  );
}
