import type { ComponentProps } from "react";
import { Button, CardSurface, Heading, ProvenanceTag, Text } from "../atoms";

type Choice = { id: string; label: string; pressed: boolean; onSelect: () => void };
type Action = { id: string; label: string; onClick: () => void; variant?: "primary" | "secondary"; disabled?: boolean };

type ActionPanelProps = {
  id: string;
  title: string;
  headingLevel?: ComponentProps<typeof Heading>["level"];
  source?: ComponentProps<typeof ProvenanceTag>["source"];
  text?: string;
  groups?: readonly { id: string; label: string; choices: readonly Choice[] }[];
  actions?: readonly Action[];
  status?: string;
  error?: string;
};

/** A card with a title, optional Demo tag, toggle groups and actions. The caller owns every handler. */
export function ActionPanel({ id, title, headingLevel = 3, source, text, groups = [], actions = [], status, error }: ActionPanelProps) {
  return (
    <section className="ui-action-panel" data-item-id={id} aria-label={title}>
      <CardSurface>
        <div className="ui-action-panel__head">
          <Heading level={headingLevel}>{title}</Heading>
          {source && <ProvenanceTag source={source} />}
        </div>
        {text && <Text>{text}</Text>}
        {groups.map((group) => (
          <div key={group.id} className="ui-action-panel__group" role="group" aria-label={group.label}>
            {group.choices.map((choice) => (
              <Button key={choice.id} variant="secondary" aria-pressed={choice.pressed} onClick={choice.onSelect}>{choice.label}</Button>
            ))}
          </div>
        ))}
        {actions.length > 0 && (
          <div className="ui-action-panel__actions">
            {actions.map(({ id: actionId, label, ...action }) => <Button key={actionId} {...action}>{label}</Button>)}
          </div>
        )}
        {status && <p className="ui-action-panel__message" role="status">{status}</p>}
        {error && <p className="ui-action-panel__message" role="alert">{error}</p>}
      </CardSurface>
    </section>
  );
}
