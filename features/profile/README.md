# profile

## Role

`profile` stores patient memory, without interpreting it.

## Does

- Identity.
- Declared history.
- Preferences.
- Call history.
- Lab results as FHIR R4 `Observation` resources.
- FHIR R4 `DiagnosticReport` resources that group those observations into panels.
- Synthetic documents (`documents`), with their text held in fixture modules and read by id with `findDocument`.

## Does not

- Does not interpret that memory.
- Does not diagnose.
- Does not compute or override a reference range or an H, L, N flag.

## Inputs and outputs

- The input is the identity, the declared history, the preferences, and the call history.
- The output is that memory, read back through `loadDemoPatientMemory` or managed through `createInMemoryProfileStore` (`PatientMemoryStore`) with bounded lists and defensive snapshot cloning.
- `@steve/shared` exports no patient-memory contract yet. `parsePatientMemory` checks the demo record in this package.

## Depends on

`@steve/shared` for the `Observation` contract (`parseObservation`). It exports no patient-memory contract yet, so this fixture and store stay in the package.

## Rules

- No interpretation.
- Never diagnose.

## Demo and production

`loadDemoPatientMemory` returns the demo patient Peter Parker. He is 32 on `2026-11-22`. His child Lina is 4 on that date. The record has `demo: true`. The demo history holds the calls that booked each visit, two more calls, and three declared notes. They name only dates that exist in a visit, a panel or a document, and carry no lab value. `createInMemoryProfileStore` seeds from `loadDemoPatientMemory` by default and bounds preferences, declared history, and call history.

Practitioner names, practice names, and street names are invented. Identifiers follow `DEMO-RPPS-0001`, with a different four-digit suffix for each practitioner. They are placeholders, not RPPS numbers and not ADELI numbers. The record has no phone and no email. It has three synthetic documents: a letter, a lab report, and a prescription. The knee X-ray is one sentence in the declared history.

Lab results are `labObservations`: synthetic FHIR R4 `Observation` resources on three dates, with LOINC codes and UCUM units. The reference range and the H, L, N flag are lab data, copied as given and never computed. FHIR system URLs are a closed list (`FHIR_SYSTEMS`); the parser accepts one only at its expected position. `labReports` are `DiagnosticReport` resources: each observation is referenced by exactly one report, and the parser rejects a dangling or repeated reference. `toSharedObservations` converts one report to shared `Observation` values: it copies the range and the flag as given and validates each value with `parseObservation`.

The recorded waits are chosen delays for a non-urgent visit in Île-de-France. The GP waited 8 days. The knee X-ray waited 7 days. The dentist waited 35 days. The pediatrician waited 14 days. The ophthalmologist waited 141 days.

## Check

`pnpm --filter @steve/profile test`

`pnpm --filter @steve/profile typecheck`

## Status

Done (demo fixture and bounded in-memory profile store). Owner:
