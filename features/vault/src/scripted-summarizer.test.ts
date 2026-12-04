import { describe, expect, test } from "vitest";
import {
  ScriptedSummarizer,
  factualSummaryRules,
} from "./index.ts";

const failureMessage = "Invalid scripted summarizer configuration";

function request(id: string) {
  return {
    document: {
      id,
      fileName: `${id}.txt`,
      mimeType: "text/plain" as const,
      text: "Synthetic document alpha.",
    },
    rules: factualSummaryRules,
  };
}

function output() {
  return {
    assertions: [{
      text: "The document is synthetic.",
      evidence: ["Synthetic document alpha"],
    }],
  };
}

describe("ScriptedSummarizer", () => {
  test("returns the configured output by document id", async () => {
    const summarizer = new ScriptedSummarizer([
      { documentId: "doc_alpha", output: output() },
      { documentId: "doc_beta", output: { assertions: [] } },
    ]);

    await expect(summarizer.summarize(request("doc_alpha"))).resolves.toEqual(output());
    await expect(summarizer.summarize(request("doc_beta"))).resolves.toEqual({
      assertions: [],
    });
  });

  test("is deterministic and returns copies", async () => {
    const summarizer = new ScriptedSummarizer([
      { documentId: "doc_alpha", output: output() },
    ]);

    const first = await summarizer.summarize(request("doc_alpha"));
    if (!Array.isArray(Reflect.get(Object(first), "assertions"))) {
      throw new Error("scripted output fixture failed");
    }
    const assertion: unknown = Reflect.get(Object(first), "assertions")[0];
    Reflect.set(Object(assertion), "text", "Changed");
    Reflect.get(Object(assertion), "evidence").push("Changed");
    const second = await summarizer.summarize(request("doc_alpha"));
    const third = await summarizer.summarize(request("doc_alpha"));

    expect(second).toEqual(output());
    expect(third).toEqual(second);
    expect(third).not.toBe(second);
  });

  test("answers an empty summary for an unknown document id", async () => {
    const summarizer = new ScriptedSummarizer([
      { documentId: "doc_alpha", output: output() },
    ]);

    await expect(summarizer.summarize(request("doc_other"))).resolves.toEqual({
      assertions: [],
    });
  });

  test("throws for a failure step", async () => {
    const summarizer = new ScriptedSummarizer([
      { documentId: "doc_alpha", output: { kind: "failure" } },
    ]);

    await expect(summarizer.summarize(request("doc_alpha"))).rejects.toThrow(
      "Scripted summarization failed",
    );
  });

  test("copies the scenario configuration", async () => {
    const scenario = { documentId: "doc_alpha", output: output() };
    const scenarios = [scenario];
    const summarizer = new ScriptedSummarizer(scenarios);

    scenario.output.assertions[0]?.evidence.push("Changed");
    scenario.output.assertions[0] = { text: "Changed", evidence: [] };
    scenarios.push({ documentId: "doc_late", output: output() });

    await expect(summarizer.summarize(request("doc_alpha"))).resolves.toEqual(output());
    await expect(summarizer.summarize(request("doc_late"))).resolves.toEqual({
      assertions: [],
    });
  });

  test.each([
    ["non-array", {}],
    ["null", null],
    ["non-record scenario", [null]],
    ["array scenario", [[]]],
    ["missing output", [{ documentId: "doc_alpha" }]],
    ["missing document id", [{ output: output() }]],
    ["unknown key", [{ documentId: "doc_alpha", output: output(), extra: 1 }]],
    ["non-string document id", [{ documentId: 1, output: output() }]],
    ["invalid document id", [{ documentId: "", output: output() }]],
    ["duplicate document id", [
      { documentId: "doc_alpha", output: output() },
      { documentId: "doc_alpha", output: output() },
    ]],
    ["too many scenarios", Array.from({ length: 101 }, (_, index) => ({
      documentId: `doc_${index}`,
      output: output(),
    }))],
  ])("rejects %s", (_name, scenarios) => {
    expect(
      () => Reflect.construct(ScriptedSummarizer, [scenarios]),
    ).toThrow(new TypeError(failureMessage));
  });

  test("accepts the maximum number of scenarios", () => {
    const scenarios = Array.from({ length: 100 }, (_, index) => ({
      documentId: `doc_${index}`,
      output: output(),
    }));

    expect(() => new ScriptedSummarizer(scenarios)).not.toThrow();
  });
});
