import { describe, expect, it } from "vitest";
import { possibleReadingDrafts } from "./readings.ts";
import { buildBiomarkerSynthesis } from "./synthesis.ts";
import { peterParkerObservations } from "./fixture.test-data.ts";

// PLACEHOLDER. Method not approved by Spidey. Word-sequence match, no regex, no model.
const diagnosticPhrases: readonly (readonly string[])[] = [
  ["you", "have"],
  ["diagnosis", "of"],
  ["diagnosed", "with"],
  ["souffrez", "de"],
  ["vous", "avez"],
  ["diagnostic", "de"],
  ["you", "suffer", "from"],
];

function words(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const char of text.normalize("NFKC").toLowerCase()) {
    if (char.toLowerCase() !== char.toUpperCase() || char === "'") {
      current += char;
    } else if (current !== "") {
      out.push(current);
      current = "";
    }
  }
  if (current !== "") out.push(current);
  return out;
}

function findDiagnosticPhrase(text: string): string | undefined {
  const tokens = words(text);
  return diagnosticPhrases
    .find((phrase) =>
      tokens.some((_, i) => phrase.every((w, k) => tokens[i + k] === w)),
    )
    ?.join(" ");
}

function allText(): string[] {
  const built = buildBiomarkerSynthesis(peterParkerObservations);
  if (!built.ok) throw new Error("fixture must parse");
  return built.value.flatMap((s) =>
    [s.value, s.referenceRange, s.trend, ...s.possibleReadings].map(
      (c) => c.text,
    ),
  );
}

describe("diagnostic phrase check (placeholder)", () => {
  it("catches each listed phrase, whatever the case or punctuation", () => {
    expect(findDiagnosticPhrase("You have anemia.")).toBe("you have");
    expect(findDiagnosticPhrase("A DIAGNOSIS, of x")).toBe("diagnosis of");
    expect(findDiagnosticPhrase("Diagnosis of x")).toBe("diagnosis of");
    expect(findDiagnosticPhrase("He was diagnosed   with y")).toBe(
      "diagnosed with",
    );
    expect(findDiagnosticPhrase("Vous souffrez de y")).toBe("souffrez de");
    expect(findDiagnosticPhrase("Vous avez, un souci")).toBe("vous avez");
    expect(findDiagnosticPhrase("Un DIAGNOSTIC de y")).toBe("diagnostic de");
    expect(findDiagnosticPhrase("Do you  suffer, from x")).toBe(
      "you suffer from",
    );
  });

  it("does not flag near misses", () => {
    expect(findDiagnosticPhrase("Others have a result")).toBeUndefined();
    expect(findDiagnosticPhrase("you can have it read")).toBeUndefined();
  });

  it("finds no diagnostic phrase in any synthesis text", () => {
    const texts = allText();
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(findDiagnosticPhrase(text)).toBeUndefined();
  });

  it("finds none in the readings texts", () => {
    for (const text of possibleReadingDrafts) {
      expect(findDiagnosticPhrase(text)).toBeUndefined();
    }
  });
});
