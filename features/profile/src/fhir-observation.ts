export const FHIR_SYSTEMS = [
  "http://loinc.org",
  "http://unitsofmeasure.org",
  "http://terminology.hl7.org/CodeSystem/observation-category",
  "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
  "http://terminology.hl7.org/CodeSystem/v2-0074",
] as const;

export const FHIR_RESOURCE_TYPES = ["Observation", "DiagnosticReport"] as const;

export const loincSystem = FHIR_SYSTEMS[0];
export const ucumSystem = FHIR_SYSTEMS[1];
export const observationCategorySystem = FHIR_SYSTEMS[2];
export const interpretationSystem = FHIR_SYSTEMS[3];
export const reportCategorySystem = FHIR_SYSTEMS[4];

export const FHIR_INTERPRETATION_CODES = ["H", "L", "N"] as const;

export type FhirInterpretationCode = (typeof FHIR_INTERPRETATION_CODES)[number];

export function isFhirSystem(value: string): boolean {
  return FHIR_SYSTEMS.some((system) => system === value);
}

export function isFhirResourceType(value: string): boolean {
  return FHIR_RESOURCE_TYPES.some((type) => type === value);
}

/** FHIR R4 Observation subset. Range and flag are lab data, copied as given. */
export type FhirQuantity = {
  readonly value: number;
  readonly unit: string;
  readonly system: typeof ucumSystem;
  readonly code: string;
};

export type FhirReferenceRange =
  | {
      readonly low: FhirQuantity;
      readonly high?: FhirQuantity;
      readonly text?: string;
    }
  | {
      readonly low?: FhirQuantity;
      readonly high: FhirQuantity;
      readonly text?: string;
    }
  | {
      readonly low?: FhirQuantity;
      readonly high?: FhirQuantity;
      readonly text: string;
    };

export type FhirObservation = {
  readonly resourceType: "Observation";
  readonly id: string;
  readonly status: "final";
  readonly category: readonly [
    {
      readonly coding: readonly [
        {
          readonly system: typeof observationCategorySystem;
          readonly code: "laboratory";
        },
      ];
    },
  ];
  readonly code: {
    readonly coding: readonly [
      {
        readonly system: typeof loincSystem;
        readonly code: string;
        readonly display: string;
      },
    ];
    readonly text: string;
  };
  readonly effectiveDateTime: string;
  readonly valueQuantity: FhirQuantity;
  readonly referenceRange: readonly [FhirReferenceRange];
  readonly interpretation: readonly [
    {
      readonly coding: readonly [
        {
          readonly system: typeof interpretationSystem;
          readonly code: FhirInterpretationCode;
        },
      ];
    },
  ];
};

/** FHIR R4 DiagnosticReport subset. It groups lab observations by reference. */
export type FhirDiagnosticReport = {
  readonly resourceType: "DiagnosticReport";
  readonly id: string;
  readonly status: "final";
  readonly category: readonly [
    {
      readonly coding: readonly [
        {
          readonly system: typeof reportCategorySystem;
          readonly code: "LAB";
        },
      ];
    },
  ];
  readonly code: FhirObservation["code"];
  readonly effectiveDateTime: string;
  readonly issued: string;
  readonly result: readonly { readonly reference: string }[];
};
