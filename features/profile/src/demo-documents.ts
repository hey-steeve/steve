const syntheticLine = "Document synthétique de démonstration.";

// Text of the old vault letter. The vault dated it 2026-11-27, after asOf, so it is 2026-11-20 here.
const appointmentLetter = [
  "Appointment letter — Nuages Mauves medical practice",
  "The letter states an appointment on 2 December at 10:00.",
  "Practitioner: Camille Lunéval (General practice).",
  "Address: 1 rue des Nuages Mauves, 75011 Paris.",
  "Please bring your carte Vitale and your administrative documents.",
].join("\n");

const prescription = [
  "Ordonnance — Cabinet médical des Mésanges-Grises",
  "Praticien : Nadège Quillien (médecin traitant).",
  "Patient : Peter Parker.",
  "Vitamine D3 : une ampoule par mois.",
  syntheticLine,
].join("\n");

export const LAB_REPORT_DATE = "2026-03-10";

type ReportQuantity = { readonly value: number };

export type ReportObservation = {
  readonly code: { readonly text: string };
  readonly effectiveDateTime: string;
  readonly valueQuantity: ReportQuantity & { readonly unit: string };
  readonly referenceRange: readonly {
    readonly low?: ReportQuantity;
    readonly high?: ReportQuantity;
    readonly text?: string;
  }[];
  readonly interpretation: readonly {
    readonly coding: readonly { readonly code: string }[];
  }[];
};

// Range and flag are copied from the observation, never computed.
function referenceText(observation: ReportObservation): string {
  const range = observation.referenceRange[0];
  if (range === undefined) {
    throw new Error("missing reference range");
  }
  const unit = observation.valueQuantity.unit;
  if (range.text !== undefined) {
    return range.text;
  }
  if (range.low !== undefined && range.high !== undefined) {
    return `${range.low.value} – ${range.high.value} ${unit}`;
  }
  if (range.low !== undefined) {
    return `à partir de ${range.low.value} ${unit}`;
  }
  if (range.high !== undefined) {
    return `jusqu'à ${range.high.value} ${unit}`;
  }
  throw new Error("empty reference range");
}

export function labReportLine(observation: ReportObservation): string {
  const flag = observation.interpretation[0]?.coding[0]?.code;
  if (flag === undefined) {
    throw new Error("missing flag");
  }
  const { value, unit } = observation.valueQuantity;
  return `${observation.code.text} : ${value} ${unit} (référence : ${referenceText(observation)}) — indicateur ${flag}`;
}

export function labReportText(
  observations: readonly ReportObservation[],
): string {
  const lines = observations
    .filter((item) => item.effectiveDateTime.startsWith(LAB_REPORT_DATE))
    .map(labReportLine);
  if (lines.length === 0) {
    throw new Error("no observation for the report date");
  }
  return [
    "Laboratoire des Brumes-Claires — résultats d'analyses sanguines",
    `Prélèvement du ${LAB_REPORT_DATE}.`,
    ...lines,
    syntheticLine,
  ].join("\n");
}

export function demoDocuments(labObservations: readonly ReportObservation[]) {
  return [
    {
      id: "doc-appointment-letter",
      title: "Appointment letter",
      kind: "letter",
      issuedOn: "2026-11-20",
      text: appointmentLetter,
      synthetic: true,
    },
    {
      id: "doc-lab-report",
      title: "Résultats d'analyses sanguines du 10 mars 2026",
      kind: "lab-report",
      issuedOn: LAB_REPORT_DATE,
      text: labReportText(labObservations),
      synthetic: true,
    },
    {
      id: "doc-prescription",
      title: "Ordonnance de vitamine D",
      kind: "prescription",
      issuedOn: "2026-11-10",
      text: prescription,
      synthetic: true,
    },
  ];
}
