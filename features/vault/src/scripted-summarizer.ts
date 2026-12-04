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
const maximumOutputDepth = 32;
const invalidConfiguration = "Invalid scripted summarizer configuration";

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isObjectLike(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isFailureStep(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === 1 &&
    Reflect.get(value, "kind") === "failure"
  );
}

function copyOutput(
  value: unknown,
  depth = 0,
  ancestors: ReadonlySet<object> = new Set(),
): unknown {
  if (!isObjectLike(value)) {
    return value;
  }
  const isArray = Array.isArray(value);
  if (!isArray && !isRecord(value)) {
    throw new TypeError(invalidConfiguration);
  }
  if (depth >= maximumOutputDepth || ancestors.has(value)) {
    throw new TypeError(invalidConfiguration);
  }
  const path = new Set(ancestors).add(value);
  if (isArray) {
    return value.map((item) => copyOutput(item, depth + 1, path));
  }
  return Object.fromEntries(
    Object.entries(value).map(
      ([key, item]) => [key, copyOutput(item, depth + 1, path)],
    ),
  );
}

export class ScriptedSummarizer implements FactualSummaryProvider {
  readonly #outputs = new Map<string, unknown>();

  constructor(scenarios: readonly ScriptedSummaryScenario[]) {
    const items: unknown = scenarios;
    if (!Array.isArray(items) || items.length > maximumScenarios) {
      throw new TypeError(invalidConfiguration);
    }
    for (const scenario of items) {
      if (!isRecord(scenario)) {
        throw new TypeError(invalidConfiguration);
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
        throw new TypeError(invalidConfiguration);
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
