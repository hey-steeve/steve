import type { Ref } from "react";
import { Button, Heading, Icon, ProvenanceTag, Text } from "../atoms";
import { ConfirmationActions } from "../molecules";

export type DocumentSendLabels = {
  title: string; recipients: string; next: string; confirmTitle: string; document: string;
  recipient: string; warning: string; confirm: string; cancel: string; retry: string;
};
export type DocumentSendResult = {
  title: string; detail?: string; source?: "live" | "scripted"; retryable?: boolean;
};
type DocumentSendProps = {
  labels: DocumentSendLabels;
  documentName: string;
  recipients: readonly { id: string; label: string }[];
  step: "choose" | "confirm" | "done";
  selectedId: string | undefined;
  pending: boolean;
  result: DocumentSendResult | undefined;
  resultRef: Ref<HTMLDivElement>;
  onSelect: (id: string) => void;
  onNext: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  onRetry: () => void;
};

/** Three steps: pick a recipient, confirm, read the result. Nothing is sent before the confirm click. */
export function DocumentSend({
  labels, documentName, recipients, step, selectedId, pending, result, resultRef, onSelect, onNext, onConfirm, onCancel, onRetry,
}: DocumentSendProps) {
  const selected = recipients.find((recipient) => recipient.id === selectedId);
  return (
    <section className="ui-document-send">
      <Heading level={2}>{labels.title}</Heading>
      {step === "choose" && (
        <>
          <fieldset className="ui-document-send__recipients">
            <legend><Text variant="label">{labels.recipients}</Text></legend>
            {recipients.map(({ id, label }) => (
              <label key={id} className="ui-document-send__recipient">
                <input type="radio" name="send-recipient" value={id} checked={id === selectedId} onChange={() => onSelect(id)} />
                <Text>{label}</Text>
              </label>
            ))}
          </fieldset>
          <Button onClick={onNext} disabled={selected === undefined}>{labels.next}</Button>
        </>
      )}
      {step === "confirm" && selected !== undefined && (
        <div className="ui-document-send__confirm">
          <Heading level={3}>{labels.confirmTitle}</Heading>
          <Text variant="caption">{labels.document}</Text>
          <Text variant="label">{documentName}</Text>
          <Text variant="caption">{labels.recipient}</Text>
          <Text variant="label">{selected.label}</Text>
          <div className="ui-document-send__warning" role="note"><Icon name="info" /><Text>{labels.warning}</Text></div>
          {result === undefined && (
            <ConfirmationActions confirmLabel={labels.confirm} declineLabel={labels.cancel}
              onConfirm={onConfirm} onDecline={onCancel} loading={pending} disabled={pending} />
          )}
        </div>
      )}
      <div className="ui-document-send__result" aria-live="polite" aria-busy={pending}>
        {result !== undefined && (
          <>
            <div ref={resultRef} tabIndex={-1}><Heading level={3}>{result.title}</Heading></div>
            {result.source !== undefined && <ProvenanceTag source={result.source} />}
            {result.detail !== undefined && <Text>{result.detail}</Text>}
            {result.retryable === true && (
              <ConfirmationActions confirmLabel={labels.retry} declineLabel={labels.cancel}
                onConfirm={onRetry} onDecline={onCancel} loading={pending} disabled={pending} />
            )}
            {step === "confirm" && result.source === undefined && result.retryable !== true && (
              <Button variant="secondary" onClick={onCancel}>{labels.cancel}</Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
