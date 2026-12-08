import type { CatalogKey } from "../i18n/catalogs/fr";
import { createTranslator } from "../i18n/translate";

// The thinking trace shows only steps that really ran for this turn. The
// server reports the triage label in a response header; the app knows the
// rest (it reads the message, runs the directory search, shows the reply).

export const triageTraceHeader = "x-steve-triage";

const triageOutcomes = ["emergency", "consult", "self-care", "need-info"] as const;
export type TriageOutcome = (typeof triageOutcomes)[number];

export type TraceStatus = "done" | "doing" | "failed";

export type TraceStep = {
  readonly id: "read" | "triage" | "search" | "answer";
  readonly title: string;
  readonly status: TraceStatus;
  readonly detail?: string;
  readonly tag?: string;
};

export type FinishedTrace = {
  readonly steps: readonly TraceStep[];
  readonly ms: number;
};

export function parseTriageOutcome(value: string | null): TriageOutcome | undefined {
  return triageOutcomes.find((outcome) => outcome === value);
}

type Translate = (key: CatalogKey) => string;
const english = createTranslator("en");
const directoryName = "Annuaire Santé";

// The catalogs exclude emergency wording until #289.
const triageCopy = {
  title: "Checking for an emergency",
  signal: "Emergency sign spotted",
  noSignal: "No emergency sign spotted",
};

export function answerStep(t: Translate): TraceStep {
  return { id: "answer", title: t("chat.trace.answer"), status: "done" };
}

export function triageStep(outcome: TriageOutcome): TraceStep {
  const title = triageCopy.title;
  if (outcome === "emergency") {
    return { id: "triage", title, status: "done", detail: triageCopy.signal };
  }
  if (outcome === "need-info") {
    return { id: "triage", title, status: "done" };
  }
  return { id: "triage", title, status: "done", detail: triageCopy.noSignal };
}

export function searchStep(
  filters: { readonly specialty: string; readonly postalCode: string },
  result:
    | { readonly kind: "searching" }
    | { readonly kind: "failed" }
    | { readonly kind: "found"; readonly count: number; readonly demo: boolean },
  t: Translate = english,
): TraceStep {
  const title = t("chat.trace.search").replace(
    /{(specialty|postcode)}/g,
    (_, key) => key === "specialty" ? filters.specialty.toLowerCase() : filters.postalCode,
  );
  if (result.kind === "searching") {
    return { id: "search", title, status: "doing", tag: directoryName };
  }
  if (result.kind === "failed") {
    return { id: "search", title, status: "failed", detail: t("chat.trace.unavailable") };
  }
  const detail =
    result.count === 0
      ? t("chat.trace.none")
      : t(result.count === 1 ? "chat.trace.one" : "chat.trace.many").replace("{count}", String(result.count));
  return result.demo
    ? { id: "search", title, status: "done", detail }
    : { id: "search", title, status: "done", detail, tag: directoryName };
}

export function baseSteps(outcome: TriageOutcome | undefined, t: Translate = english): readonly TraceStep[] {
  const readStep: TraceStep = { id: "read", title: t("chat.trace.read"), status: "done" };
  return outcome === undefined ? [readStep] : [readStep, triageStep(outcome)];
}

export function elapsedLabel(ms: number, t: Translate = english): string {
  return t("chat.trace.elapsed").replace("{seconds}", String(Math.max(1, Math.round(ms / 1000))));
}

export function traceSummary(trace: FinishedTrace, t: Translate = english): string {
  const count = trace.steps.length;
  return t(count === 1 ? "chat.trace.summary.one" : "chat.trace.summary.many")
    .replace("{elapsed}", elapsedLabel(trace.ms, t))
    .replace("{count}", String(count));
}
