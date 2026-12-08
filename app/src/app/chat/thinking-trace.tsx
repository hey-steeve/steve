import { steveFace } from "../../chat/faces";
import { elapsedLabel, traceSummary, type FinishedTrace, type TraceStep } from "../../chat/thinking-trace";
import { useT } from "../../i18n";
import { ThinkingTrace } from "../../ui/organisms";

export function LiveTrace({ steps, startedAt }: {
  readonly steps: readonly TraceStep[];
  readonly startedAt: number;
}) {
  const t = useT();
  return <ThinkingTrace kind="live" steps={steps} startedAt={startedAt} faceSrc={steveFace.thinking}
    label={t("chat.trace.thinking")} statusLabel={t("chat.trace.status")}
    inProgressLabel={t("chat.trace.progress")} elapsedLabel={(ms) => elapsedLabel(ms, t)} />;
}

export function TraceSummary({ trace }: { readonly trace: FinishedTrace }) {
  const t = useT();
  return <ThinkingTrace kind="summary" steps={trace.steps} label={traceSummary(trace, t)}
    inProgressLabel={t("chat.trace.progress")} />;
}
