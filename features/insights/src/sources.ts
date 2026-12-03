/** Sources a claim may cite. The lab report has no public URL. */
export const allowedSources = [
  { id: "lab-report", kind: "lab-report", title: "Laboratory report" },
  {
    id: "medlineplus-hemoglobin",
    kind: "external",
    title: "Hemoglobin Test",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/hemoglobin-test/",
  },
  {
    id: "medlineplus-ferritin",
    kind: "external",
    title: "Ferritin Blood Test",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/ferritin-blood-test/",
  },
  {
    id: "medlineplus-glucose",
    kind: "external",
    title: "Blood Glucose Test",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/blood-glucose-test/",
  },
  {
    id: "medlineplus-cholesterol",
    kind: "external",
    title: "Cholesterol Levels",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/cholesterol-levels/",
  },
  {
    id: "medlineplus-tsh",
    kind: "external",
    title: "TSH (Thyroid-stimulating hormone) Test",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/tsh-thyroid-stimulating-hormone-test/",
  },
  {
    id: "medlineplus-vitamin-d",
    kind: "external",
    title: "Vitamin D Test",
    publisher: "MedlinePlus (NIH, US National Library of Medicine)",
    url: "https://medlineplus.gov/lab-tests/vitamin-d-test/",
  },
] as const;

export type AllowedSource = (typeof allowedSources)[number];
export type SourceId = AllowedSource["id"];

/** At least one source. An empty list does not compile. */
export type Provenance = readonly [SourceId, ...SourceId[]];

export type Claim = {
  readonly text: string;
  readonly sources: Provenance;
};

export type BiomarkerSynthesis = {
  readonly code: string;
  readonly unit: string;
  readonly value: Claim;
  readonly referenceRange: Claim;
  readonly trend: Claim;
  readonly possibleReadings: readonly Claim[];
};

/** Public page per LOINC code. Other codes cite the lab report only. */
export const explainerByCode: ReadonlyMap<string, SourceId> = new Map<string, SourceId>([
  ["718-7", "medlineplus-hemoglobin"],
  ["2276-4", "medlineplus-ferritin"],
  ["1558-6", "medlineplus-glucose"],
  ["13457-7", "medlineplus-cholesterol"],
  ["3016-3", "medlineplus-tsh"],
  ["1989-3", "medlineplus-vitamin-d"],
]);
