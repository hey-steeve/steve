import { expect, it } from "vitest";
import { createDemoPatientMemorySeed, loadDemoPatientMemory } from "./demo-user.ts";
import { labReportLine, labReportText } from "./demo-documents.ts";
import { findDocument } from "./documents.ts";
import { parsePatientMemory, PatientMemoryParseError } from "./memory.ts";

const ids = ["doc-appointment-letter", "doc-lab-report", "doc-prescription"];

const realIdentifier =
  /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+33|0033|0)[\s.]?[1-9](?:[\s.]?\d{2}){4}|\d{9,}|https?:\/\/|www\./i;

function seedWith(documents: unknown) {
  return { ...createDemoPatientMemorySeed(), documents };
}

function firstDocument() {
  const document = createDemoPatientMemorySeed().documents[0];
  if (document === undefined) throw new Error("no document");
  return document;
}

function rejectedPath(input: unknown): string {
  try {
    parsePatientMemory(input);
  } catch (error) {
    if (error instanceof PatientMemoryParseError) return error.path;
    throw error;
  }
  throw new Error("expected a parse error");
}

it("reads every demo document by id", () => {
  const { documents } = loadDemoPatientMemory();
  expect(documents.map((document) => document.id)).toEqual(ids);
  for (const id of ids) {
    const found = findDocument(documents, id);
    expect(found?.id).toBe(id);
    expect(found?.text.length).toBeGreaterThan(0);
    expect(found?.synthetic).toBe(true);
  }
});

it("finds a document by exact id only", () => {
  const { documents } = loadDemoPatientMemory();
  expect(findDocument(documents, "doc-unknown")).toBeUndefined();
  expect(findDocument(documents, "DOC-LAB-REPORT")).toBeUndefined();
  expect(findDocument(documents, "doc-lab-report ")).toBeUndefined();
  expect(findDocument(documents, "doc-lab")).toBeUndefined();
});

it("keeps the vault appointment letter verbatim", () => {
  const letter = findDocument(loadDemoPatientMemory().documents, "doc-appointment-letter");
  expect(letter?.kind).toBe("letter");
  expect(letter?.issuedOn).toBe("2026-11-20");
  expect(letter?.text.split("\n")).toEqual([
    "Appointment letter — Nuages Mauves medical practice",
    "The letter states an appointment on 2 December at 10:00.",
    "Practitioner: Camille Lunéval (General practice).",
    "Address: 1 rue des Nuages Mauves, 75011 Paris.",
    "Please bring your carte Vitale and your administrative documents.",
  ]);
});

it("passes the real-identifier guard on every document", () => {
  for (const document of loadDemoPatientMemory().documents) {
    expect(realIdentifier.test(document.text)).toBe(false);
    expect(realIdentifier.test(document.title)).toBe(false);
  }
});

it("rejects a document text that looks like a real identifier", () => {
  const base = firstDocument();
  const bad = [
    "Écrire à jean@example.com",
    "Appeler le 01 43 00 00 00",
    "Voir https://example.org/doc",
    "Numéro 123456789",
  ];
  for (const text of bad) {
    expect(rejectedPath(seedWith([{ ...base, text }]))).toBe("documents[0].text");
  }
});

it("accepts an empty document list", () => {
  expect(parsePatientMemory(seedWith([])).documents).toEqual([]);
});

it("rejects a malformed document list", () => {
  const base = firstDocument();
  const second = { ...base, id: "doc-two" };
  const { documents: _omitted, ...withoutDocuments } = createDemoPatientMemorySeed();
  expect(rejectedPath(withoutDocuments)).toBe("documents");
  expect(rejectedPath(seedWith("nope"))).toBe("documents");
  expect(rejectedPath(seedWith([{ ...base, extra: "x" }]))).toBe("documents[0].extra");
  expect(rejectedPath(seedWith([{ ...base, kind: "memo" }]))).toBe("documents[0].kind");
  expect(rejectedPath(seedWith([{ ...base, synthetic: false }]))).toBe("documents[0].synthetic");
  expect(rejectedPath(seedWith([base, { ...second, id: base.id }]))).toBe("documents[1].id");
  expect(rejectedPath(seedWith([{ ...base, issuedOn: "2026-11-23" }]))).toBe("documents[0].issuedOn");
  expect(rejectedPath(seedWith([{ ...base, issuedOn: "2026-02-30" }]))).toBe("documents[0].issuedOn");
  expect(rejectedPath(seedWith([{ ...base, id: "doc with spaces" }]))).toBe("documents[0].id");
});

it("builds the lab report lines from the observations of its date", () => {
  const seed = createDemoPatientMemorySeed();
  const report = findDocument(parsePatientMemory(seed).documents, "doc-lab-report");
  const dated = seed.labObservations.filter((item) =>
    item.effectiveDateTime.startsWith("2026-03-10"),
  );
  expect(dated).toHaveLength(5);
  expect(report?.issuedOn).toBe("2026-03-10");
  expect(report?.text.split("\n")).toEqual([
    "Laboratoire des Brumes-Claires — résultats d'analyses sanguines",
    "Prélèvement du 2026-03-10.",
    "Hémoglobine : 15 g/dL (référence : 13 – 17 g/dL) — indicateur N",
    "Ferritine : 55 ng/mL (référence : 30 – 400 ng/mL) — indicateur N",
    "Glycémie à jeun : 104 mg/dL (référence : 70 – 100 mg/dL) — indicateur H",
    "Cholestérol LDL : 118 mg/dL (référence : Valeur cible du laboratoire : moins de 130 mg/dL) — indicateur N",
    "TSH : 4.6 mUI/L (référence : 0.4 – 4 mUI/L) — indicateur H",
    "Document synthétique de démonstration.",
  ]);
});

it("copies the flag from the observation instead of recomputing it", () => {
  const observations = createDemoPatientMemorySeed().labObservations;
  const target = observations.find((item) => item.id === "hb-2026-03");
  if (target === undefined) throw new Error("no observation");
  const flipped = structuredClone(target);
  const coding = flipped.interpretation[0]?.coding[0];
  if (coding === undefined) throw new Error("no coding");
  coding.code = "L";
  expect(labReportLine(flipped)).toContain("indicateur L");
  expect(labReportLine(target)).toContain("indicateur N");
  const changed = labReportText(observations.map((item) => (item === target ? flipped : item)));
  expect(changed).toContain("Hémoglobine : 15 g/dL (référence : 13 – 17 g/dL) — indicateur L");
});
