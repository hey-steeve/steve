"use client";

import { useId, type ReactNode, type Ref } from "react";
import { Button, Heading } from "../atoms";

type CallPanelProps = {
  image: ReactNode;
  heading?: string;
  status?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionRef?: Ref<HTMLButtonElement>;
};

export function CallPanel({ image, heading, status, actionLabel, onAction, actionRef }: CallPanelProps) {
  const headingId = useId();
  const title = heading?.trim();
  const message = status?.trim();
  const label = actionLabel?.trim();

  return (
    <section className="ui-call-panel" aria-labelledby={title ? headingId : undefined}>
      <span className="ui-call-panel__image" aria-hidden="true">{image}</span>
      {title && <div id={headingId}><Heading level={2}>{title}</Heading></div>}
      {message && <p role="status">{message}</p>}
      {label && onAction && <Button ref={actionRef} onClick={onAction}>{label}</Button>}
    </section>
  );
}
