# insights

## Role

`insights` turns shared `Observation` values into a sourced biomarker synthesis: latest value, reference range, trend, possible readings.

## Public API

- `synthesizeBiomarkers(observations, { actionLog, clock })` returns `{ syntheses, logged }` or a `ParseResult` failure. It appends one `synthesis` entry to the `ActionLogWriter`. `logged: false` means the append failed. The synthesis is still returned.
- `buildBiomarkerSynthesis(observations)` is the same without the log.
- `allowedSources`: typed `as const` list of the sources a claim may cite. `SourceId` is derived from it. The lab report has no URL. The six MedlinePlus pages have an https URL.
- Types `BiomarkerSynthesis`, `Claim`, `Provenance`. `Provenance` is a non-empty tuple: a claim without a source does not compile.
- `possibleReadingTexts`: the draft wording, per lab flag (H, L, N). Spidey reviews it before merge. `possibleReadingDrafts` is the same five lines as one flat list.
- `trendDirection`.

## Owns

- The claim shape and the allowed sources.
- The trend: first value against last value of one code, ordered by `effectiveAt`, plain number comparison.
- The possible-readings texts. A code with no explainer page has no possible-readings claims.

## Does not own

- No diagnosis, no risk score, no treatment advice.
- The reference range and the flag are copied from the lab, never computed.
- No import of `profile`. Input is the shared `Observation`.
- No front.

## Check

`pnpm --filter @steve/insights test`

`pnpm --filter @steve/insights typecheck`

The diagnostic-phrase test (`src/diagnostic-words.test.ts`) is a PLACEHOLDER. Method not approved by Spidey. It splits text into words and compares word sequences. It uses no regex and no model.
