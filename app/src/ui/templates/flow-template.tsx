import type { ReactNode } from "react";
import { Sheet } from "../organisms";
import { TemplateHeader } from "./template-header";

type FlowTemplateProps = {
  title: string;
  step: { current: number; total: number; label: string };
  backHref?: string | undefined;
  backLabel?: string | undefined;
  children: ReactNode;
  actions?: ReactNode;
};

function wholeStep(value: number) {
  return Number.isFinite(value) ? Math.max(1, Math.trunc(value)) : 1;
}

export function FlowTemplate({ title, step, backHref, backLabel, children, actions }: FlowTemplateProps) {
  const total = wholeStep(step.total);
  const current = Math.min(wholeStep(step.current), total);
  const progressLabel = step.label.trim();

  return (
    <div className="ui-flow-template">
      <TemplateHeader title={title} backHref={backHref} backLabel={backLabel} />
      {progressLabel && (
        <div className="ui-flow-template__progress" role="progressbar" aria-label={progressLabel}
          aria-valuemin={1} aria-valuemax={total} aria-valuenow={current}>
          {Array.from({ length: total }, (_, index) => (
            <span key={index} data-filled={index < current} />
          ))}
        </div>
      )}
      <Sheet>
        {children}
        {actions != null && typeof actions !== "boolean" && <footer className="ui-flow-template__actions">{actions}</footer>}
      </Sheet>
    </div>
  );
}
