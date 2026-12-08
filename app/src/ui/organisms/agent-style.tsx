"use client";

import { Button, CardSurface, Heading, Tag, Text } from "../atoms";

type AgentStyleProps = {
  id?: string;
  title: string;
  groups: readonly {
    id: string;
    label: string;
    options: readonly { value: string; label: string; onSelect: () => void }[];
    selected: string;
    lockedTag?: string | undefined;
  }[];
  previewLabel: string;
  preview: string;
};

export function AgentStyle({ id, title, groups, previewLabel, preview }: AgentStyleProps) {
  return (
    <section id={id} className="ui-agent-style" aria-label={title}>
      <CardSurface>
        <Heading level={2}>{title}</Heading>
        {groups.map(({ id, label, options, selected, lockedTag }) => {
          const locked = lockedTag !== undefined;
          return (
            <fieldset key={id} disabled={locked}>
              <legend>{label}{locked && <> <Tag>{lockedTag}</Tag></>}</legend>
              <div className="ui-agent-style__options">
                {options.map(({ value, label, onSelect }) => (
                  <Button
                    key={value}
                    variant="secondary"
                    disabled={locked}
                    aria-pressed={!locked && selected === value}
                    onClick={onSelect}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </fieldset>
          );
        })}
        <div className="ui-agent-style__preview">
          <Text variant="label">{previewLabel}</Text>
          <Text><q>{preview}</q></Text>
        </div>
      </CardSurface>
    </section>
  );
}
