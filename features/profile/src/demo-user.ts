import { demoDocuments } from "./demo-documents.ts";
import {
  interpretationSystem,
  loincSystem,
  observationCategorySystem,
  reportCategorySystem,
  ucumSystem,
} from "./fhir-observation.ts";
import { parsePatientMemory, type PatientMemory } from "./memory.ts";

const kneeNote =
  "Douleur du genou droit depuis le 12 janvier 2026, apparue après une course. Le 20 janvier 2026, le médecin traitant a noté : « douleur du genou droit depuis le 12 janvier 2026, après une course ». Il a prescrit une radio du genou. Radio du genou faite le 27 janvier 2026.";

export const frenchMonths = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

function frenchDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${frenchMonths[(month ?? 1) - 1]} ${year}`;
}

type Bounds = {
  readonly low?: number;
  readonly high?: number;
  readonly text?: string;
};

function quantity(value: number, unit: string, code: string) {
  return { value, unit, system: ucumSystem, code };
}

// Official LOINC display names. The French name stays in code.text.
export const loincDisplay = {
  "718-7": "Hemoglobin [Mass/volume] in Blood",
  "2276-4": "Ferritin [Mass/volume] in Serum or Plasma",
  "1558-6": "Fasting glucose [Mass/volume] in Serum or Plasma",
  "13457-7":
    "Cholesterol in LDL [Mass/volume] in Serum or Plasma by calculation",
  "3016-3": "Thyrotropin [Units/volume] in Serum or Plasma",
  "1989-3": "25-hydroxyvitamin D3 [Mass/volume] in Serum or Plasma",
} as const;

// The range and the flag are lab data. They are copied as given, never computed.
function demoObservation(
  id: string,
  loinc: keyof typeof loincDisplay,
  name: string,
  at: string,
  value: number,
  unit: readonly [string, string],
  range: Bounds,
  flag: "H" | "L" | "N",
) {
  const [label, code] = unit;
  return {
    resourceType: "Observation",
    id,
    status: "final",
    category: [
      {
        coding: [{ system: observationCategorySystem, code: "laboratory" }],
      },
    ],
    code: {
      coding: [{ system: loincSystem, code: loinc, display: loincDisplay[loinc] }],
      text: name,
    },
    effectiveDateTime: at,
    valueQuantity: quantity(value, label, code),
    referenceRange: [
      {
        ...(range.low === undefined
          ? {}
          : { low: quantity(range.low, label, code) }),
        ...(range.high === undefined
          ? {}
          : { high: quantity(range.high, label, code) }),
        ...(range.text === undefined ? {} : { text: range.text }),
      },
    ],
    interpretation: [
      { coding: [{ system: interpretationSystem, code: flag }] },
    ],
  };
}

const gdl = ["g/dL", "g/dL"] as const;
const ngml = ["ng/mL", "ng/mL"] as const;
const mgdl = ["mg/dL", "mg/dL"] as const;
const miul = ["mUI/L", "m[IU]/L"] as const;

function demoLabObservations() {
  const march25 = "2025-03-10T08:30:00+01:00";
  const sept25 = "2025-09-15T08:15:00+02:00";
  const march26 = "2026-03-10T08:30:00+01:00";
  const ldlText = "Valeur cible du laboratoire : moins de 130 mg/dL";
  return [
    demoObservation("hb-2025-03", "718-7", "Hémoglobine", march25, 14.8, gdl, { low: 13, high: 17 }, "N"),
    demoObservation("fer-2025-03", "2276-4", "Ferritine", march25, 28, ngml, { low: 30, high: 400 }, "L"),
    demoObservation("glu-2025-03", "1558-6", "Glycémie à jeun", march25, 92, mgdl, { low: 70, high: 100 }, "N"),
    demoObservation("ldl-2025-03", "13457-7", "Cholestérol LDL", march25, 138, mgdl, { high: 130, text: ldlText }, "H"),
    demoObservation("tsh-2025-03", "3016-3", "TSH", march25, 2.1, miul, { low: 0.4, high: 4 }, "N"),
    demoObservation("hb-2025-09", "718-7", "Hémoglobine", sept25, 14.6, gdl, { low: 13, high: 17 }, "N"),
    demoObservation("fer-2025-09", "2276-4", "Ferritine", sept25, 41, ngml, { low: 30, high: 400 }, "N"),
    // Lab flag H although 126 is under the high bound: the flag is copied, not recomputed.
    demoObservation("ldl-2025-09", "13457-7", "Cholestérol LDL", sept25, 126, mgdl, { high: 130, text: ldlText }, "H"),
    demoObservation("tsh-2025-09", "3016-3", "TSH", sept25, 2.4, miul, { low: 0.4, high: 4 }, "N"),
    demoObservation("vitd-2025-09", "1989-3", "Vitamine D", sept25, 18, ngml, { low: 30, high: 100 }, "L"),
    demoObservation("hb-2026-03", "718-7", "Hémoglobine", march26, 15, gdl, { low: 13, high: 17 }, "N"),
    demoObservation("fer-2026-03", "2276-4", "Ferritine", march26, 55, ngml, { low: 30, high: 400 }, "N"),
    demoObservation("glu-2026-03", "1558-6", "Glycémie à jeun", march26, 104, mgdl, { low: 70, high: 100 }, "H"),
    demoObservation("ldl-2026-03", "13457-7", "Cholestérol LDL", march26, 118, mgdl, { high: 130, text: ldlText }, "N"),
    demoObservation("tsh-2026-03", "3016-3", "TSH", march26, 4.6, miul, { low: 0.4, high: 4 }, "H"),
  ];
}

// Generic LOINC code for a laboratory report: the panels mix analytes.
const reportCode = {
  coding: [{ system: loincSystem, code: "11502-2", display: "Laboratory report" }],
  text: "Bilan sanguin",
};

function demoReport(
  id: string,
  at: string,
  issued: string,
  results: readonly string[],
) {
  return {
    resourceType: "DiagnosticReport",
    id,
    status: "final",
    category: [{ coding: [{ system: reportCategorySystem, code: "LAB" }] }],
    code: { coding: reportCode.coding.map((c) => ({ ...c })), text: reportCode.text },
    effectiveDateTime: at,
    issued,
    result: results.map((result) => ({ reference: `Observation/${result}` })),
  };
}

function demoLabReports() {
  return [
    demoReport("bilan-2025-03", "2025-03-10T08:30:00+01:00", "2025-03-10T14:00:00+01:00", [
      "hb-2025-03", "fer-2025-03", "glu-2025-03", "ldl-2025-03", "tsh-2025-03",
    ]),
    demoReport("bilan-2025-09", "2025-09-15T08:15:00+02:00", "2025-09-15T13:30:00+02:00", [
      "hb-2025-09", "fer-2025-09", "ldl-2025-09", "tsh-2025-09", "vitd-2025-09",
    ]),
    demoReport("bilan-2026-03", "2026-03-10T08:30:00+01:00", "2026-03-10T14:00:00+01:00", [
      "hb-2026-03", "fer-2026-03", "glu-2026-03", "ldl-2026-03", "tsh-2026-03",
    ]),
  ];
}

const visits = [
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
] as const;

const declaredEvents = [
  { kind: "note", text: "Prise de sang faite le 15 septembre 2025." },
  { kind: "note", text: "Prise de sang faite le 10 mars 2026." },
  {
    kind: "note",
    text: "Le 10 novembre 2026, le médecin traitant a délivré une ordonnance de vitamine D.",
  },
] as const;

function bookingCall(visit: (typeof visits)[number]) {
  return {
    at: visit.requestedOn,
    direction: "out",
    summary: `Appel pour prendre rendez-vous : ${visit.practitioner.practice}, ${visit.practitioner.name}. Rendez-vous obtenu le ${frenchDate(visit.seenOn)}.`,
  } as const;
}

function demoCallHistory() {
  return [
    {
      at: "2025-03-10",
      direction: "in",
      summary: "Appel du laboratoire : le bilan sanguin du 10 mars 2025 est prêt.",
    },
    ...visits.map(bookingCall),
    {
      at: "2026-11-08",
      direction: "out",
      summary: "Appel au cabinet médical des Mésanges-Grises, Nadège Quillien, pour une ordonnance de vitamine D, délivrée le 10 novembre 2026.",
    },
  ] as const;
}

export function createDemoPatientMemorySeed() {
  const labObservations = demoLabObservations();
  return {
    demo: true,
    asOf: "2026-11-22",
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
      ...structuredClone(visits),
      ...structuredClone(declaredEvents),
    ],
    preferences: [
      "Créneaux après 18 h en semaine, ou le samedi matin.",
      "Prévenir la veille si le rendez-vous est en journée.",
    ],
    callHistory: demoCallHistory().map((call) => ({ ...call })),
    labObservations,
    labReports: demoLabReports(),
    documents: demoDocuments(labObservations),
  };
}

export function loadDemoPatientMemory(): PatientMemory {
  return parsePatientMemory(createDemoPatientMemorySeed());
}
