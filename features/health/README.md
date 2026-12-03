# @steve/health

## Role

This package makes a mock Apple Health `export.xml` for the synthetic Peter Parker demo profile. It also reads an `export.xml` back into typed records.

## Public API

- `generateDemoExport(clock)` returns the XML text. `clock` is a `HealthClock` (`now(): Date`). An invalid date throws `HealthExportError`.
- `buildRecord(input)` is the only way to build a record. It looks the unit up in the closed list. An unknown type returns `{ ok: false, error: "unknown-type" }`.
- `HEALTH_RECORD_LIST` is the closed list: body mass (`kg`), step count (`count`), active energy burned (`kcal`).
- `parseHealthExport(xml, options?)` returns `{ ok: true, value: ImportedRecord[] }` or `{ ok: false, error }`. It never throws on bad input. `error.kind` is `malformed-xml`, `unknown-record-type`, `missing-unit`, `unit-not-allowed`, `invalid-value`, `invalid-date`, `forbidden-markup` or `too-large`. Options: `maxBytes` (UTF-16 length of the text, default 64 MiB) and `maxRecords` (default 1,000,000).
- `DEMO_EXPORT_DAYS` is 42. The export covers 42 days, ending on the clock's UTC day.

The output is deterministic. Dates use UTC and the offset `+0000`. No random values.

## Fixture

`fixtures/demo-export.xml` is the output for the clock `2028-03-10T12:00:00Z`. A test checks that it does not drift. To rewrite it, run the generator with that clock and save the result.

## Importer

The parser is hand-written, with no dependency. It skips the DOCTYPE without reading any declaration, so no entity is declared, expanded or fetched. Only `&amp; &lt; &gt; &quot; &apos;` and valid numeric references decode. Any other named entity is `forbidden-markup`. The source has no `node:` import.

Only top-level `Record` elements are read, and only their attributes. Other elements and nested children are skipped, including `Record` inside `Correlation`.

By design, a real export with a record type outside the closed list fails with `unknown-record-type`. Only the three types are supported.

## Owns

- The mock export generator.
- The export importer.
- The closed record list and its units.

## Does not own

- No evolution computation yet (a follow-up issue).
- No HealthKit schema check yet (the same follow-up).
- No real HealthKit access.
- No blood panels.
