import type {
  FactualSummaryProvider,
  FactualSummaryRequest,
} from "./contracts.ts";
import { validateLookupId } from "./validation.ts";

export type ScriptedSummaryScenario = {
  readonly documentId: string;
  readonly output: unknown;
};

const maximumScenarios = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFailureStep(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === 1 &&
    Reflect.get(value, "kind") === "failure"
  );
}

function copyOutput(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => copyOutput(item));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, copyOutput(item)]),
    );
  }
  return value;
}

export class ScriptedSummarizer implements FactualSummaryProvider {
  readonly #outputs = new Map<string, unknown>();

  constructor(scenarios: readonly ScriptedSummaryScenario[]) {
    const items: unknown = scenarios;
    if (!Array.isArray(items) || items.length > maximumScenarios) {
      throw new TypeError("Invalid scripted summarizer configuration");
    }
    for (const scenario of items) {
      if (!isRecord(scenario)) {
        throw new TypeError("Invalid scripted summarizer configuration");
      }
      const keys = Object.keys(scenario);
      const documentId: unknown = Reflect.get(scenario, "documentId");
      if (
        keys.length !== 2 ||
        !keys.includes("documentId") ||
        !keys.includes("output") ||
        typeof documentId !== "string" ||
        !validateLookupId(documentId).ok ||
        this.#outputs.has(documentId)
      ) {
        throw new TypeError("Invalid scripted summarizer configuration");
      }
      this.#outputs.set(documentId, copyOutput(Reflect.get(scenario, "output")));
    }
  }

  summarize(request: FactualSummaryRequest): Promise<unknown> {
    const documentId = request.document.id;
    const output = this.#outputs.has(documentId)
      ? this.#outputs.get(documentId)
      : { assertions: [] };
    if (isFailureStep(output)) {
      return Promise.reject(new Error("Scripted summarization failed"));
    }
    return Promise.resolve(copyOutput(output));
  }
}
