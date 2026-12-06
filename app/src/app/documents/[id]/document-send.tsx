"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useLocale, useT } from "../../../i18n";
import { DocumentSend, type DocumentSendResult } from "../../../ui/organisms";
import { documentDateTime } from "../format";
import { sendDocumentAction } from "./actions";
import type { SendOutcome } from "./send-outcome";

type Props = { documentId: string; documentName: string; recipients: readonly { id: string; label: string }[] };

/** Owns the send flow. The request id is made on the first confirm click and reused by every retry. */
export function DocumentSendFlow(props: Props) {
  return <Flow key={props.documentId} {...props} />;
}

function Flow({ documentId, documentName, recipients }: Props) {
  const t = useT();
  const locale = useLocale();
  const [recipientId, setRecipientId] = useState<string>();
  const [step, setStep] = useState<"choose" | "confirm" | "done">("choose");
  const [outcome, setOutcome] = useState<SendOutcome>();
  const [pending, start] = useTransition();
  const request = useRef<{ key: string; id: string }>(undefined);
  const inFlight = useRef(false);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (outcome !== undefined) resultRef.current?.focus(); }, [outcome]);

  const reset = () => { request.current = undefined; setOutcome(undefined); };

  function send() {
    if (inFlight.current || recipientId === undefined) return;
    const key = `${documentId}:${recipientId}`;
    try {
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    } catch {
      setOutcome({ status: "terminal" });
      return;
    }
    inFlight.current = true;
    const requestId = request.current.id;
    start(async () => {
      try {
        const result = await sendDocumentAction({ requestId, documentId, recipientId, confirmed: true })
          .catch((): SendOutcome => ({ status: "retryable" }));
        setOutcome(result);
        if (result.status === "sent") setStep("done");
      } finally {
        inFlight.current = false;
      }
    });
  }

  let result: DocumentSendResult | undefined;
  if (outcome?.status === "sent") {
    const when = t("documents.send.sent.at").replace("{date}", documentDateTime(locale, outcome.sentAt));
    result = {
      title: t("documents.send.sent"), source: "scripted", detail: outcome.deduplicated ? `${when} ${t("documents.send.sent.again")}` : when,
    };
  } else if (outcome?.status === "retryable") {
    result = { title: t("documents.send.retryable"), retryable: true };
  } else if (outcome !== undefined) {
    result = { title: t("documents.send.terminal") };
  }

  return (
    <DocumentSend
      labels={{
        title: t("documents.send.title"), recipients: t("documents.send.recipients"), next: t("documents.send.next"),
        confirmTitle: t("documents.send.confirm.title"), document: t("documents.send.document"), recipient: t("documents.send.recipient"),
        warning: t("documents.send.warning"), confirm: t("documents.send.confirm"), cancel: t("documents.send.cancel"), retry: t("common.retry"),
      }}
      documentName={documentName} recipients={recipients} step={step} selectedId={recipientId} pending={pending}
      result={result} resultRef={resultRef}
      onSelect={(id) => { reset(); setRecipientId(id); }}
      onNext={() => setStep("confirm")}
      onConfirm={send}
      onRetry={send}
      onCancel={() => { reset(); setStep("choose"); }}
    />
  );
}
