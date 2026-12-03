import {
  type DeclaredEntry,
  isFhirResourceType,
  isFhirSystem,
  createDemoPatientMemorySeed,
  loadDemoPatientMemory,
  parsePatientMemory,
  PatientMemoryParseError,
} from "./index.ts";
import { frenchMonths, loincDisplay } from "./demo-user.ts";
import { expect, it } from "vitest";

const asOf = "2026-11-22";

const kneeNote =
  "Douleur du genou droit depuis le 12 janvier 2026, apparue après une course. Le 20 janvier 2026, le médecin traitant a noté : « douleur du genou droit depuis le 12 janvier 2026, après une course ». Il a prescrit une radio du genou. Radio du genou faite le 27 janvier 2026.";

const waitBand: Record<string, readonly [number, number]> = {
  "médecin traitant": [2, 21],
  "chirurgien-dentiste": [14, 90],
  ophtalmologue: [60, 240],
  radiologue: [2, 21],
  pédiatre: [3, 28],
};

const expected = {
  demo: true,
  asOf,
  identity: {
    givenName: "Peter",
    familyName: "Parker",
    birthDate: "1994-04-07",
    ageYears: 32,
    situation: "Parent d'un enfant, en activité.",
    children: [
      {
        givenName: "Lina",
        birthDate: "2022-06-03",
        ageYears: 4,
      },
    ],
  },
  declaredHistory: [
    { kind: "note", text: kneeNote },
    {
      kind: "visit",
      specialty: "ophtalmologue",
      practitioner: {
        name: "Céleste Vandroux",
        practice: "Cabinet d'ophtalmologie des Nénuphars-Clos",
        identifier: "DEMO-RPPS-0003",
        address: "42 avenue des Nénuphars-Clos, 92100 Boulogne-Billancourt",
      },
      requestedOn: "2025-06-03",
      seenOn: "2025-10-22",
      waitDays: 141,
      reason: "Contrôle de la vue",
    },
    {
      kind: "visit",
      specialty: "chirurgien-dentiste",
      practitioner: {
        name: "Basile Hortemel",
        practice: "Cabinet dentaire des Ateliers-Calmes",
        identifier: "DEMO-RPPS-0002",
        address: "6 impasse des Ateliers-Calmes, 75012 Paris",
      },
      requestedOn: "2025-10-14",
      seenOn: "2025-11-18",
      waitDays: 35,
      reason: "Contrôle dentaire",
    },
    {
      kind: "visit",
      specialty: "médecin traitant",
      practitioner: {
        name: "Nadège Quillien",
        practice: "Cabinet médical des Mésanges-Grises",
        identifier: "DEMO-RPPS-0001",
        address: "18 rue des Mésanges-Grises, 75011 Paris",
      },
      requestedOn: "2026-01-12",
      seenOn: "2026-01-20",
      waitDays: 8,
      reason: "Douleur du genou droit",
    },
    {
      kind: "visit",
      specialty: "radiologue",
      practitioner: {
        name: "Maël Kervadec",
        practice: "Cabinet de radiologie des Cerisiers-Muets",
        identifier: "DEMO-RPPS-0004",
        address: "9 place des Cerisiers-Muets, 75010 Paris",
      },
      requestedOn: "2026-01-20",
      seenOn: "2026-01-27",
      waitDays: 7,
      reason: "Radio du genou",
    },
    {
      kind: "visit",
      specialty: "pédiatre",
      practitioner: {
        name: "Aurore Plumecocq",
        practice: "Cabinet de pédiatrie du Pont-aux-Lavandes",
        identifier: "DEMO-RPPS-0005",
        address: "15 rue du Pont-aux-Lavandes, 75020 Paris",
      },
      requestedOn: "2026-02-02",
      seenOn: "2026-02-16",
      waitDays: 14,
      reason: "Visite de suivi pour Lina",
    },
    { kind: "note", text: "Prise de sang faite le 15 septembre 2025." },
    { kind: "note", text: "Prise de sang faite le 10 mars 2026." },
    {
      kind: "note",
      text: "Le 10 novembre 2026, le médecin traitant a délivré une ordonnance de vitamine D.",
    },
  ],
  preferences: [
    "Créneaux après 18 h en semaine, ou le samedi matin.",
    "Prévenir la veille si le rendez-vous est en journée.",
  ],
  callHistory: createDemoPatientMemorySeed().callHistory,
  labObservations: createDemoPatientMemorySeed().labObservations,
  labReports: createDemoPatientMemorySeed().labReports,
  documents: createDemoPatientMemorySeed().documents,
};

const realIdentifier =
  /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+33|0033|0)[\s.]?[1-9](?:[\s.]?\d{2}){4}|\d{9,}|https?:\/\/|www\./i;

const forbiddenKey =
  /vault|document|fichier|storage|file|url|phone|email|courriel|téléphone|telephone|rpps|adeli|finess|nir|sécu|secu/i;

const interpretation =
  /ménisque|entorse|arthrose|fracture|diagnostic|suspicion|bénin|bénigne|compte[- ]rendu|pas d'anomalie|\bnormale?\b/i;

function isNote(
  entry: DeclaredEntry,
): entry is Extract<DeclaredEntry, { kind: "note" }> {
  return entry.kind === "note";
}

function isVisit(
  entry: DeclaredEntry,
): entry is Extract<DeclaredEntry, { kind: "visit" }> {
  return entry.kind === "visit";
}

function calendarDays(start: string, end: string): number {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  if (
    startYear === undefined ||
    startMonth === undefined ||
    startDay === undefined ||
    endYear === undefined ||
    endMonth === undefined ||
    endDay === undefined
  ) {
    throw new Error(`bad date: ${start} ${end}`);
  }
  return (
    (Date.UTC(endYear, endMonth - 1, endDay) -
      Date.UTC(startYear, startMonth - 1, startDay)) /
    86_400_000
  );
}

function completedYears(birthDate: string, on: string): number {
  const [birthYear, birthMonth, birthDay] = birthDate.split("-").map(Number);
  const [onYear, onMonth, onDay] = on.split("-").map(Number);
  if (
    birthYear === undefined ||
    birthMonth === undefined ||
    birthDay === undefined ||
    onYear === undefined ||
    onMonth === undefined ||
    onDay === undefined
  ) {
    throw new Error(`bad date: ${birthDate} ${on}`);
  }
  let age = onYear - birthYear;
  if (onMonth < birthMonth || (onMonth === birthMonth && onDay < birthDay)) {
    age -= 1;
  }
  return age;
}

function walk(
  value: unknown,
  visit: (path: string, key: string, text: string) => void,
  path = "",
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walk(item, visit, `${path}[${index}]`);
    });
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const next = path === "" ? key : `${path}.${key}`;
      if (typeof child === "string") {
        visit(next, key, child);
      } else {
        walk(child, visit, next);
      }
    }
  }
}

it("loads the demo memory for Peter Parker", () => {
  expect(loadDemoPatientMemory()).toEqual(expected);
  expect(parsePatientMemory(createDemoPatientMemorySeed())).toEqual(expected);
});

it("records ages and past waits as declared facts", () => {
  const memory = loadDemoPatientMemory();
  expect(memory.demo).toBe(true);
  expect(memory.asOf).toBe(asOf);
  expect(memory.identity.ageYears).toBe(
    completedYears(memory.identity.birthDate, memory.asOf),
  );
  expect(memory.identity.children).toHaveLength(1);
  const child = memory.identity.children[0];
  if (child === undefined) {
    throw new Error("missing child");
  }
  expect(child.givenName).toBe("Lina");
  expect(child.ageYears).toBe(completedYears(child.birthDate, memory.asOf));

  const visits = memory.declaredHistory.filter(isVisit);
  expect(visits.map((visit) => visit.specialty).sort()).toEqual(
    Object.keys(waitBand).sort(),
  );
  for (const visit of visits) {
    expect(visit.requestedOn <= visit.seenOn).toBe(true);
    expect(visit.seenOn < memory.asOf).toBe(true);
    expect(visit.seenOn >= "2025-01-01").toBe(true);
    expect(visit.requestedOn <= "2026-12-31").toBe(true);
    expect(calendarDays(visit.requestedOn, visit.seenOn)).toBe(visit.waitDays);
    const band = waitBand[visit.specialty];
    if (band === undefined) {
      throw new Error(`missing wait band for ${visit.specialty}`);
    }
    expect(visit.waitDays).toBeGreaterThanOrEqual(band[0]);
    expect(visit.waitDays).toBeLessThanOrEqual(band[1]);
  }
});

it("keeps the knee X-ray as a history sentence", () => {
  const memory = loadDemoPatientMemory();
  const notes = memory.declaredHistory.filter(isNote);
  expect(notes.map((note) => note.text).join("\n")).toContain(
    "Radio du genou faite le 27 janvier 2026",
  );
  expect(notes.map((note) => note.text).join("\n")).toContain(
    "le médecin traitant a noté",
  );
  expect(notes.map((note) => note.text).join("\n")).toContain(
    "prescrit une radio du genou",
  );
  const imaging = memory.declaredHistory
    .filter(isVisit)
    .find((visit) => visit.specialty === "radiologue");
  expect(imaging?.reason).toBe("Radio du genou");
  const { documents: _documents, ...withoutDocuments } = memory;
  expect(JSON.stringify(withoutDocuments)).not.toMatch(
    /vault|document|compte[- ]rendu|fichier/i,
  );
});

function guardFailures(memory: unknown): string[] {
  const failures: string[] = [];
  walk(memory, (path, key, text) => {
    if (key === "system" && isFhirSystem(text)) {
      return;
    }
    if (key === "resourceType" && isFhirResourceType(text)) {
      return;
    }
    if (
      realIdentifier.test(text) ||
      interpretation.test(text) ||
      forbiddenKey.test(key)
    ) {
      failures.push(path);
    }
  });
  return failures;
}

it("marks the fixture as demo and carries no real identifier", () => {
  const memory = loadDemoPatientMemory();
  expect(memory.demo).toBe(true);
  expect(guardFailures(memory)).toEqual([]);
  const identifiers: string[] = [];
  walk(memory, (_path, key, text) => {
    if (key === "identifier") {
      expect(text).toMatch(/^DEMO-RPPS-\d{4}$/);
      identifiers.push(text);
    }
  });
  expect(identifiers).toHaveLength(5);
  expect(new Set(identifiers).size).toBe(identifiers.length);
});

it("makes the fixture walk report an unlisted URL in a system field", () => {
  const bad = structuredClone(createDemoPatientMemorySeed());
  const coding = bad.labObservations[0]?.code.coding[0];
  if (coding === undefined) {
    throw new Error("missing coding");
  }
  Object.assign(coding, { system: "https://example.org/codes" });
  expect(guardFailures(bad)).toEqual([
    "labObservations[0].code.coding[0].system",
  ]);
});

it("makes the fixture walk report an unlisted resource type or free text with diagnostic", () => {
  const bad = structuredClone(createDemoPatientMemorySeed());
  const report = bad.labReports[0];
  if (report === undefined) {
    throw new Error("missing report");
  }
  Object.assign(report, { resourceType: "DiagnosticReportX" });
  expect(guardFailures(bad)).toEqual(["labReports[0].resourceType"]);
  Object.assign(report, { resourceType: "DiagnosticReport" });
  Object.assign(report.code, { text: "Bilan diagnostic" });
  expect(guardFailures(bad)).toEqual(["labReports[0].code.text"]);
  const wrongKey = structuredClone(createDemoPatientMemorySeed());
  const first = wrongKey.labReports[0];
  if (first === undefined) {
    throw new Error("missing report");
  }
  Object.assign(first, { status: "DiagnosticReport" });
  expect(guardFailures(wrongKey)).toEqual(["labReports[0].status"]);
});

it("rejects a record that is not demo or that looks real", () => {
  expect(PatientMemoryParseError).toBeTypeOf("function");
  expect(() => parsePatientMemory({ ...expected, demo: false })).toThrow(
    PatientMemoryParseError,
  );
  expect(() =>
    parsePatientMemory({ ...expected, vault: "radio-du-genou" }),
  ).toThrow(PatientMemoryParseError);
  expect(() =>
    parsePatientMemory({
      ...expected,
      identity: { ...expected.identity, givenName: "peter@example.com" },
    }),
  ).toThrow(PatientMemoryParseError);
  expect(() =>
    parsePatientMemory({
      ...expected,
      identity: {
        ...expected.identity,
        situation: "Appeler le 01 43 00 00 00",
      },
    }),
  ).toThrow(PatientMemoryParseError);
  const history = expected.declaredHistory.map((entry) => {
    if (entry.kind !== "visit" || entry.specialty !== "radiologue") {
      return entry;
    }
    return {
      ...entry,
      practitioner: { ...entry.practitioner, identifier: "10000000001" },
    };
  });
  expect(() =>
    parsePatientMemory({ ...expected, declaredHistory: history }),
  ).toThrow(PatientMemoryParseError);
  const onDemoDay = expected.declaredHistory.map((entry) => {
    if (entry.kind !== "visit" || entry.specialty !== "radiologue") {
      return entry;
    }
    return { ...entry, requestedOn: asOf, seenOn: asOf, waitDays: 0 };
  });
  expect(() =>
    parsePatientMemory({ ...expected, declaredHistory: onDemoDay }),
  ).toThrow(PatientMemoryParseError);
  const shifted = expected.declaredHistory.map((entry) => {
    if (entry.kind !== "visit" || entry.specialty !== "radiologue") {
      return entry;
    }
    return { ...entry, waitDays: entry.waitDays + 1 };
  });
  expect(() =>
    parsePatientMemory({ ...expected, declaredHistory: shifted }),
  ).toThrow(PatientMemoryParseError);
  const duplicated = expected.declaredHistory.map((entry) => {
    if (entry.kind !== "visit") {
      return entry;
    }
    return {
      ...entry,
      practitioner: { ...entry.practitioner, identifier: "DEMO-RPPS-0001" },
    };
  });
  expect(() =>
    parsePatientMemory({ ...expected, declaredHistory: duplicated }),
  ).toThrow(PatientMemoryParseError);
});

it("reads a declared call back unchanged", () => {
  const call = {
    at: "2026-01-20",
    direction: "in" as const,
    summary: "Appel pour la douleur du genou.",
  };
  expect(
    parsePatientMemory({ ...expected, callHistory: [call] }).callHistory,
  ).toEqual([call]);
  expect(() =>
    parsePatientMemory({
      ...expected,
      callHistory: [{ ...call, at: asOf }],
    }),
  ).toThrow(PatientMemoryParseError);
  expect(() =>
    parsePatientMemory({
      ...expected,
      callHistory: [{ ...call, direction: "sideways" }],
    }),
  ).toThrow(PatientMemoryParseError);
});

it("returns a fresh memory on each load", () => {
  expect(loadDemoPatientMemory()).toEqual(loadDemoPatientMemory());
  expect(loadDemoPatientMemory()).not.toBe(loadDemoPatientMemory());
});

it("keeps a load free of an earlier seed mutation", () => {
  const seed = createDemoPatientMemorySeed();
  seed.identity.givenName = "Wade";
  expect(loadDemoPatientMemory().identity.givenName).toBe("Peter");
});

const frenchName: Record<string, string> = {
  "718-7": "Hémoglobine",
  "2276-4": "Ferritine",
  "1558-6": "Glycémie à jeun",
  "13457-7": "Cholestérol LDL",
  "3016-3": "TSH",
  "1989-3": "Vitamine D",
};

it("gives each lab observation its official LOINC display and a French text", () => {
  const observations = createDemoPatientMemorySeed().labObservations;
  expect(observations).toHaveLength(15);
  for (const observation of observations) {
    const coding = observation.code.coding[0];
    if (coding === undefined) {
      throw new Error("missing coding");
    }
    const table: Record<string, string> = loincDisplay;
    expect(coding.display).toBe(table[coding.code]);
    expect(coding.display).not.toBe(observation.code.text);
    expect(observation.code.text).toBe(frenchName[coding.code]);
  }
});

const longDate = /\b(\d{1,2}) (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (\d{4})\b/g;

function frenchLong(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${frenchMonths[(month ?? 1) - 1]} ${year}`;
}

function historyTexts(memory: ReturnType<typeof loadDemoPatientMemory>): string[] {
  return [
    ...memory.callHistory.map((call) => call.summary),
    ...memory.declaredHistory.filter(isNote).map((note) => note.text),
  ];
}

it("books each visit with one call on its request date", () => {
  const memory = loadDemoPatientMemory();
  const visits = memory.declaredHistory.filter(isVisit);
  expect(visits).toHaveLength(5);
  for (const visit of visits) {
    const calls = memory.callHistory.filter((call) => call.at === visit.requestedOn);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.direction).toBe("out");
    expect(calls[0]?.summary).toContain(visit.practitioner.name);
    expect(calls[0]?.summary).toContain(frenchLong(visit.seenOn));
  }
  expect(memory.callHistory.map((call) => call.summary).join("\n")).toContain(
    "22 octobre 2025",
  );
  expect(memory.callHistory.length).toBeGreaterThanOrEqual(5);
  expect(memory.callHistory.length).toBeLessThanOrEqual(8);
});

it("keeps the call history and the visits in date order before asOf", () => {
  const memory = loadDemoPatientMemory();
  const dates = memory.callHistory.map((call) => call.at);
  expect(dates).toEqual([...dates].sort());
  for (const at of dates) {
    expect(at < memory.asOf).toBe(true);
  }
  for (const visit of memory.declaredHistory.filter(isVisit)) {
    expect(visit.requestedOn <= visit.seenOn).toBe(true);
    expect(visit.seenOn < memory.asOf).toBe(true);
  }
});

it("names only dates that exist in a visit, a panel or a document", () => {
  const seed = createDemoPatientMemorySeed();
  const known = new Set<string>();
  for (const visit of loadDemoPatientMemory().declaredHistory.filter(isVisit)) {
    known.add(frenchLong(visit.requestedOn));
    known.add(frenchLong(visit.seenOn));
  }
  for (const report of seed.labReports) {
    known.add(frenchLong(report.effectiveDateTime.slice(0, 10)));
  }
  for (const document of seed.documents) {
    known.add(frenchLong(document.issuedOn));
  }
  const named = historyTexts(loadDemoPatientMemory()).flatMap((text) => [
    ...text.matchAll(longDate),
  ]);
  expect(named.length).toBeGreaterThan(0);
  for (const match of named) {
    expect(known.has(match[0])).toBe(true);
  }
});

it("writes no lab value or flag in the calls and notes", () => {
  const seed = createDemoPatientMemorySeed();
  const values = new Set(
    seed.labObservations.map((observation) => String(observation.valueQuantity.value)),
  );
  for (const text of historyTexts(loadDemoPatientMemory())) {
    const tokens = text.replace(longDate, "").match(/\d+(?:[.,]\d+)?/g) ?? [];
    for (const token of tokens) {
      expect(values.has(token.replace(",", "."))).toBe(false);
    }
    expect(text).not.toMatch(/ \([HLN]\)| H\)|indicateur|ferritine|glyc[ée]mie|LDL|TSH|hémoglobine/i);
  }
});
