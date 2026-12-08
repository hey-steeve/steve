"use client";

import { useEffect, useId, useState } from "react";
import { Icon, Tag } from "../atoms";

type TraceStep = {
  readonly id: string;
  readonly title: string;
  readonly status: "done" | "doing" | "failed";
  readonly detail?: string;
  readonly tag?: string;
};

type ThinkingTraceProps = {
  readonly steps: readonly TraceStep[];
  readonly inProgressLabel: string;
} & (
  | {
      readonly kind: "live";
      readonly label: string;
      readonly statusLabel: string;
      readonly faceSrc: string;
      readonly startedAt: number;
      readonly elapsedLabel: (ms: number) => string;
    }
  | { readonly kind: "summary"; readonly label: string }
);

export function ThinkingTrace(props: ThinkingTraceProps) {
  return props.kind === "live" ? <LiveTrace {...props} /> : <TraceSummary {...props} />;
}

function LiveTrace(props: Extract<ThinkingTraceProps, { kind: "live" }>) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="ui-thinking-trace" role="status" aria-live="polite" aria-label={props.statusLabel}>
      <div className="ui-thinking-trace__head">
        <img src={props.faceSrc} alt="" width={34} height={34} />
        <span>
          <strong>{props.label}</strong>
          <span className="ui-thinking-trace__time">{props.elapsedLabel(now - props.startedAt)}</span>
        </span>
      </div>
      <TraceSteps {...props} />
    </div>
  );
}

function TraceSummary(props: Extract<ThinkingTraceProps, { kind: "summary" }>) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <div className="ui-thinking-trace" data-collapsed={!open}>
      <button type="button" className="ui-thinking-trace__summary"
        aria-expanded={open} aria-controls={panel} onClick={() => setOpen((current) => !current)}>
        <span aria-hidden="true" />
        {props.label}
        <Icon name="chevron-right" />
      </button>
      <div id={panel} hidden={!open}>
        {open && <TraceSteps {...props} />}
      </div>
    </div>
  );
}

function TraceSteps({ steps, inProgressLabel }: Pick<ThinkingTraceProps, "steps" | "inProgressLabel">) {
  return (
    <ol className="ui-thinking-trace__steps" role="list">
      {steps.map((step) => (
        <li key={step.id} data-status={step.status}>
          <span className="ui-thinking-trace__marker" aria-hidden="true">
            {step.status === "done" ? "✓" : step.status === "failed" ? "!" : null}
          </span>
          <div className="ui-thinking-trace__copy">
            <span className="ui-thinking-trace__step-title">
              {step.title}
              {step.status === "doing" && <span className="ui-thinking-trace__sr"> {inProgressLabel}</span>}
            </span>
            {step.detail !== undefined && <span>{step.detail}</span>}
            {step.tag !== undefined && <Tag tone="lavender">{step.tag}</Tag>}
          </div>
        </li>
      ))}
    </ol>
  );
}
