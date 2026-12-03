# @steve/health

## Role

This package makes a mock Apple Health `export.xml` for the synthetic Peter Parker demo profile. A real Apple Health import can replace the mock later.

## Public API

- `generateDemoExport(clock)` returns the XML text. `clock` is a `HealthClock` (`now(): Date`). An invalid date throws `HealthExportError`.
- `buildRecord(input)` is the only way to build a record. It looks the unit up in the closed list. An unknown type returns `{ ok: false, error: "unknown-type" }`.
- `HEALTH_RECORD_LIST` is the closed list: body mass (`kg`), step count (`count`), active energy burned (`kcal`).
- `DEMO_EXPORT_DAYS` is 42. The export covers 42 days, ending on the clock's UTC day.

The output is deterministic. Dates use UTC and the offset `+0000`. No random values.

## Fixture

`fixtures/demo-export.xml` is the output for the clock `2028-03-10T12:00:00Z`. A test checks that it does not drift. To rewrite it, run the generator with that clock and save the result.

## Owns

- The mock export generator.
- The closed record list and its units.

## Does not own

- No importer, no evolution, no schema check yet: that is #160.
- No real HealthKit access.
- No blood panels.
