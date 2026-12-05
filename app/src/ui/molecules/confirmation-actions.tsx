import { Button } from "../atoms";

type ConfirmationActionsProps = {
  confirmLabel: string;
  declineLabel: string;
  onConfirm: () => void;
  onDecline: () => void;
  loading?: boolean;
  disabled?: boolean;
  label?: string;
};

export function ConfirmationActions({
  confirmLabel, declineLabel, onConfirm, onDecline, loading = false, disabled = false, label,
}: ConfirmationActionsProps) {
  return (
    <div className="ui-confirmation-actions" role="group" aria-label={label?.trim() ? label : undefined}>
      <Button variant="secondary" onClick={onDecline} disabled={disabled || loading}>{declineLabel}</Button>
      <Button onClick={onConfirm} loading={loading} disabled={disabled}>{confirmLabel}</Button>
    </div>
  );
}
