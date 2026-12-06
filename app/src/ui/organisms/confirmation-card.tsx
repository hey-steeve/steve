import type { ComponentProps } from "react";
import { Heading, Icon, IconChip, ProvenanceTag, Tag, Text } from "../atoms";
import { ConfirmationActions } from "../molecules";

type ConfirmationCardProps = {
  id: string;
  source: ComponentProps<typeof ProvenanceTag>["source"];
  status: string;
  received?: string;
  name: string;
  subtitle?: string;
  proposed: { label: string; value: string };
  reason?: string;
  linked?: { label: string; title: string; when: string };
  note?: string;
  confirmLabel: string;
  declineLabel: string;
  onConfirm: () => void;
  onDecline: () => void;
  loading?: boolean;
  disabled?: boolean;
  actionsLabel?: string;
  headingLevel?: 2 | 3 | 4;
};

export function ConfirmationCard({
  id, source, status, received, name, subtitle, proposed, reason, linked, note,
  confirmLabel, declineLabel, onConfirm, onDecline, loading = false, disabled = false,
  actionsLabel, headingLevel = 3,
}: ConfirmationCardProps) {
  return (
    <div className="ui-confirmation">
      <article className="ui-confirmation-card" data-item-id={id}>
        {status.trim() && <Tag tone="lavender"><Icon name="clock" />{status}</Tag>}
        <ProvenanceTag source={source} />
        {received?.trim() && <Text variant="caption">{received}</Text>}
        {(name.trim() || subtitle?.trim()) && <div>
          {name.trim() && <Heading level={headingLevel}>{name}</Heading>}
          {subtitle?.trim() && <Text>{subtitle}</Text>}
        </div>}
        {(proposed.label.trim() || proposed.value.trim()) && (
          <div className="ui-confirmation-card__proposed">
            <IconChip name="calendar" />
            <div>
              {proposed.label.trim() && <Text variant="caption">{proposed.label}</Text>}
              {proposed.value.trim() && <Text variant="label">{proposed.value}</Text>}
            </div>
          </div>
        )}
        {reason?.trim() && <div className="ui-confirmation-card__reason" role="note">
          <Icon name="info" /><Text>{reason}</Text>
        </div>}
        {linked && (linked.label.trim() || linked.title.trim() || linked.when.trim()) && (
          <div className="ui-confirmation-card__linked">
            {linked.label.trim() && <Text variant="caption">{linked.label}</Text>}
            {linked.title.trim() && <Text variant="label">{linked.title}</Text>}
            {linked.when.trim() && <Text>{linked.when}</Text>}
          </div>
        )}
        {confirmLabel.trim() && declineLabel.trim() && (
          <ConfirmationActions confirmLabel={confirmLabel.trim()} declineLabel={declineLabel.trim()}
            onConfirm={onConfirm} onDecline={onDecline} loading={loading} disabled={disabled}
            {...(actionsLabel ? { label: actionsLabel } : {})} />
        )}
      </article>
      {note?.trim() && <p><Text variant="caption">{note}</Text></p>}
    </div>
  );
}
