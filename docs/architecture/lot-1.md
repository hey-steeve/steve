# Lot 1 architecture note

## Status

- Date: 2026-12-03.
- Base commit: d4cab07 (origin/main).
- Issue list: #143 to #164. #143 is done. #144 is this PR.
- Scope: back-end only. Prevention only. Partners are simulated. No real data. Emergency text is unchanged.
- Line counts and sizes in this note are estimates, not measurements. Every measurement that was not run is marked PENDING.

## Existing code reused

Nothing is persisted today. Every store is in memory. No `package.json` lists `zod`, so validation is hand-rolled.

- **Booking, scripted caller and history.**
  - `ScriptedPracticeCaller` is at `features/booking/src/scripted-practice-caller.ts:41`. It is driven by scripted steps.
  - Its history is `PracticeCallInput[]` (`:44`). It holds the request and the practitioner only. It has no outcome, no timestamp and no script text.
  - It drops the oldest entry past 100 (`:20`, `:87-89`). It is not append-only, so the action log must not reuse it (#150 says the same).
  - The port is `PracticeCaller` (`features/booking/src/index.ts:58`). The 2-partner stop exists: `MAX_ATTEMPTS = 2` (`:12`) and `candidates.slice(0, MAX_ATTEMPTS)` (`:96`).
  - `bookAppointment(request, candidates, caller)` is at `:90`. It takes no clock.
  - Responses are `confirmed`, `refused`, `unavailable` (`:44-51`). #150 maps them to confirmed, declined, no answer.
- **Agenda, `.ics` and in-memory store.**
  - `AppointmentStorage` is synchronous (`features/agenda/src/types.ts:97`). `InMemoryAppointmentStorage` is at `in-memory-storage.ts:9`.
  - `createAgenda` is at `agenda.ts:47`. A duplicate id returns `already-exists` (`:62-64`). Non-confirmed input returns `not-confirmed` (`types.ts:71`). The default cap is 1,000 (`types.ts:12`).
  - `exportIcs` is at `agenda.ts:130`. It uses an injectable `AgendaClock` (`types.ts:104`).
  - `ConfirmedAppointment` has `startsAt` and `endsAt` and no follow-up state (`types.ts:40-52`).
  - The calendar gateway is a port with a scripted double only.
- **Reminders.**
  - `ReminderService` is at `features/reminders/src/contracts.ts:226`. `ReminderDependencies.now` is injectable (`:218-224`).
  - `AgendaAppointment` has `startAt` only (`:19-24`). A "done?" needs an end time (#152 adds `endAt?`).
  - `ReminderStorage` is async with a state-checked `replace` (`:139-148`). The cap is 1,000 (`:11`).
  - There is no "done?" and no user answer today.
  - The app already glues agenda to reminders in `app/src/app/agenda/demo-reminder-schedule.ts:22`. That file is front code. It is not the model for lot 1 glue.
- **Profile, Peter Parker.**
  - The seed is `createDemoPatientMemorySeed` (`features/profile/src/demo-user.ts`). `callHistory` is `[]` (`:101`).
  - `PatientMemory` is at `features/profile/src/memory.ts:56`. The real-identifier guard is at `:65`. Parsing is hand-rolled and rejects unknown keys. A new field needs a parser edit.
  - The README says the record has no document (`features/profile/README.md:38`).
  - The only demo document today is the appointment letter in the vault app (`app/src/app/vault/vault-server.ts:20-26`). #161 moves it to `features/profile`.

### Stale facts in `AGENTS.md`

Same list as #164. Re-checked against HEAD. All still hold.

| Line | Stale claim | Fact |
|---|---|---|
| `:7` | Repo holds only the skeleton, no domain types | Features have code |
| `:11` | `shared/` holds `VoiceProvider`, logger, LLM client | `shared/src/index.ts` exports tokens, marmot, conversation and directory only |
| `:65` | Call `log()` from `@steve/shared/logger` | `shared/package.json` exports `.` only. The logger arrives with #158 |
| `:27` | Booking "places the outbound voice call" | Only a port and a scripted double exist |
| `:29` | Agenda "syncs Google Calendar" | Only a port and a scripted gateway exist |
| `:33`, `:37`, `:107` | Describe vault and inbox | Code removed by #146, #147, #148. The READMEs stay |
| `:97` | Zod not installed | Not stale. Do not change |

Another gap, not in #164. `booking`, `agenda`, `reminders` and `profile` do not declare `@steve/shared` in `package.json`. Only `conversation`, `directory` and `triage` do. The first PR that imports shared in each package adds it (#150, #152, #154). Each edit touches `pnpm-lock.yaml`.

## Packages and boundaries

Rule. A feature imports `@steve/shared` only. Only `app/` imports a feature, through its public index. So glue between features lives in `app/src/journey/`, not in `app/src/app/` (front) and not in a feature (#143).

| Package or path | New or changed | Owns | Issues |
|---|---|---|---|
| `shared/` | changed | Pure contracts and port types. Logger. No storage, no `node:fs` | #158, #145 |
| `features/action-log` | new | Append-only log API, in-memory storage. Implements `ActionLogWriter` | #149 |
| `features/booking` | changed | Call record, script, 2-partner rule, log write | #150 |
| `features/agenda` | unchanged code | Confirmed-only calendar. README edit only | #151, #164 |
| `features/reminders` | changed, additive | Notification model, scheduling, storage (#152). Answer and follow-up state (#159) | #152, #159 |
| `features/health` | new | Mock `export.xml` generator (#153). Importer, evolution, schema check (#160) | #153, #160 |
| `features/profile` | changed | FHIR panels (#154), documents (#161), history (#162) | #154, #161, #162 |
| `features/insights` | new | Synthesis, `Provenance`, allowed sources | #155 |
| `features/vault`, `features/inbox` | code removed | Only the READMEs stay | #146, #147 |
| `app/src/app/{vault,inbox}` | removed | Front pages. Needs Spidey's OK | #148 |
| `app/src/journey/` | new, non-UI | Glue and orchestrator. Imports features by index | #151, #159, #163, #156 |
| `app/src/server/persistence/` | new, server-only | File adapters for the feature storage ports | #149, #151, #152 |

- `node:fs` stays out of feature indexes. A feature index reaches client bundles. `app/src/app/agenda/agenda-client.tsx:7` imports `@steve/agenda`.
- `insights` takes shared `Observation` values. It never imports `profile`.
- Boundary check. `app-shared-boundary` flags a PR that changes both `app/` and `shared/`. No lot 1 PR mixes them on purpose. #163 and #156 touch `app/` only.

## Issue map

"Depends on" is copied from each issue text.

| Issue | Subject | Depends on | Main files or packages | Owner of shared files |
|---|---|---|---|---|
| #145 | Contracts: action log with `ActionLogWriter`, notification, observation | #144, #158 | `shared/src/{action-log,notification,observation}.ts`, `shared/src/index.ts` | Owns `shared/src/index.ts` after #158 |
| #146 | Remove vault code | #144, #148 | `features/vault/src`, `app/package.json`, `app/next.config.ts`, `pnpm-lock.yaml` | First of the lockfile chain |
| #147 | Remove inbox code | #144, #146, #148 | `features/inbox/src`, same three app files | Second of the chain |
| #148 | Remove `/vault` and `/inbox` pages | #144 | `app/src/app/{vault,inbox}`, links in `app/src/chat`, `app/src/search`, `app/src/community`, `app/src/app/profile` | Front PR. No shared file |
| #149 | Action log package, file adapter | #145, #147 | `features/action-log`, `app/src/server/persistence/`, `app/package.json`, `app/next.config.ts`, `pnpm-lock.yaml` | Third of the chain |
| #150 | Simulated calls, script, max 2 partners | #145, #149 | `features/booking`, `package.json` (adds shared), lockfile | Owns the `booking` dependency edit |
| #151 | Confirmed booking to calendar | #149, #150 | `app/src/journey/`, `app/src/server/persistence/` | Creates `app/src/journey/` |
| #152 | Notifications part 1 | #145, #149, #151 | `features/reminders/src/contracts.ts`, new notification files, `package.json`, lockfile | Owns `contracts.ts` edit first |
| #153 | Apple Health part 1 | #144, #145 | `features/health`, lockfile | Creates `features/health` |
| #154 | Profile part 1, FHIR panels | #144, #145 | `features/profile/src/memory.ts`, `demo-user.ts`, `package.json`, lockfile | Owns `memory.ts` edit first |
| #155 | Sourced biomarker synthesis | #145, #149, #154 | `features/insights`, lockfile | Creates `features/insights` |
| #156 | End-to-end test | #150, #151, #152, #159, #160, #154, #155, #163 | `app/src/journey/*.e2e.test.ts` | None. Test only |
| #158 | Logger | #144 | `shared/src/logger.ts`, `shared/package.json`, `shared/src/index.ts` | Owns `shared/package.json` edit |
| #159 | Notifications part 2 | #145, #149, #152 | `features/reminders`, `app/src/journey/follow-up.ts` | Second edit of `reminders` |
| #160 | Apple Health part 2 | #153 | `features/health`, `tooling/healthkit-validate.mjs`, XML library, lockfile | Second edit of `health` |
| #161 | Profile part 2, documents | #154 | `features/profile/src/documents-fixture.ts`, `memory.ts`, README | Second edit of `memory.ts` |
| #162 | Profile part 3, history | #161 | `features/profile/src/demo-user.ts`, `memory.ts` | Third edit of `memory.ts` |
| #163 | Journey orchestrator | #149, #150, #151, #152, #154, #159 | `app/src/journey/` | Second user of `app/src/journey/` |
| #164 | Docs refresh | #146, #147, #148, #156, #158 | `AGENTS.md`, READMEs | None |

#143 is done (PR #157). #144 is this note.

## Merge order

Given by Capri. It matches every "Depends on" above.

1. #143 (done)
2. #144 (this PR)
3. #158
4. #145
5. #148
6. #146
7. #147
8. #149
9. #150
10. #151
11. #152
12. #159
13. #153
14. #160
15. #154
16. #161
17. #162
18. #155
19. #163
20. #156
21. #164

Rule. Any PR that edits `pnpm-lock.yaml` lands in sequence. Before the push, merge `origin/main` and regenerate the lockfile.

#146, #147 and #149 also share `app/package.json` and `app/next.config.ts`. Order stays #146, #147, #149.

## Types and signatures

Contracts only. Final names are fixed in each PR. Result style for new code is `{ ok: true; value } | { ok: false; error }`, as in `reminders/contracts.ts:207`. Validators are hand-rolled and return only the parsed copy.

- **#158.** `@steve/shared/logger`. Levels info, warn, error. Structured context. Injectable sink. Sensitive fields are redacted. No `node:fs`.
- **#145.** In `shared/src/`.
  - `ActionLogEntry`. Fields are actor (`steve`, simulated `partner`, `user`), action, timestamp, outcome and a link to the related object.
  - `ActionLogWriter`. One `append` that takes a new entry and returns the stored entry or an error. No update, no delete.
  - `Notification`. Kinds are reminder before and "done?" after. It carries the user's answer.
  - `Observation`. Value, unit, reference range, H/L/N flag. Range and flag are copied data. No function computes them. A test pins the export list of the module.
  - Each has a `parse*` validator and a malformed-input test.
- **#149.** `createActionLog({ storage, now, generateId })`. `ActionLogStorage` has `append` and `readAll` only. At the cap, append returns `full` and drops nothing. `InMemoryActionLogStorage` lives in the package. The JSONL adapter lives in `app/src/server/persistence/`.
- **#150.** `bookAppointment(request, candidates, caller, options?)`. The three-argument form stays (`app/src/app/booking/booking-client.tsx:9` imports booking). Options carry the `ActionLogWriter`, a clock and a script. A script is the deterministic simulated dialogue, defined in #150.
- **#151.** `registerConfirmedBooking` in `app/src/journey/`. It maps a confirmed booking to a `ConfirmedAppointment`, with `id` from the request id and `reference` from the confirmation id. `BookingResult` has no address. The address comes from the shared `Practitioner` (`shared/src/directory.ts`). The file adapter is synchronous, because `AppointmentStorage` is synchronous.
- **#152.** `AgendaAppointment.endAt?`. `NotificationStorage` with create, get, list, state-checked replace. `planForAppointment` and `dispatchDue`.
- **#159.** `NotificationService.answer`. Follow-up state is `upcoming`, `awaiting-answer`, `done`, `not-done`. It lives in the notification record. Agenda stays confirmed-only. Glue in `app/src/journey/follow-up.ts` maps `endsAt` to `endAt`.
- **#153.** `generateDemoExport(clock)`. Closed list of record types (body mass, step count, active energy burned) and units. No XML parser here.
- **#160.** `parseHealthExport`, `evolution`. The XML library is chosen by D in this PR, with the reason in the PR text. `tooling/healthkit-validate.mjs`.
- **#154.** FHIR R4 `Observation` and `DiagnosticReport` panels in `profile`. A conversion returns shared `Observation` values and copies range and flag.
- **#161.** `documents` field on `PatientMemory`. Text in TypeScript fixtures. #162 adds history to the seed.
- **#155.** `allowedSources` typed list. `Claim` carries a non-empty `Provenance` list, so a claim without a source does not compile. `synthesizeBiomarkers` logs through `ActionLogWriter`.
- **#163.** `createJourneyRuntime({ dataDir, now })` in `app/src/journey/`. A flag H or L gives a proposal. N gives none. The flag is read, never computed.
- **#156.** Test only. One end-to-end test in `app/src/journey/`.

## Prototype decisions

### 1. Storage that survives a restart

Fixed by #151: synchronous file storage in `app/src/server/persistence/`. #149 and #152 use the same place for their adapters.

| Option | Note |
|---|---|
| A. JSON and JSONL files behind the existing ports | No dependency. Keeps the ports. Agenda needs a synchronous adapter |
| B. `node:sqlite` | One file, queries. Stability on Node 24 not checked |
| C. Postgres and Prisma | Excluded. No DB, no migration, no deploy |

Recommendation. A. The issues already fix it.

Measurements, all PENDING.
- **Crash test.** 1,000 acknowledged appends in a child process, SIGKILL at a random point, reload. Target proposed. 0 lost acknowledged entries, 0 corrupt records. PENDING.
- **Contract table.** Run the in-memory storage tests against the file adapters, including `state-conflict`. PENDING.
- **Cap load.** Load time at the caps. Threshold to be set by Spidey. PENDING.
- **Client bundle.** `pnpm --filter @steve/app build`, then `node tooling/check-voice-client-bundle.mjs`. No `node:fs` in a client chunk. PENDING.
- **Node version.** Only if B comes back. PENDING.

### 2. Action log location

Fixed by #149: new package `features/action-log`. The writer port is in `shared/` (#145). The file adapter is in `app/` (#149).

| Option | Note |
|---|---|
| A. New package `features/action-log` | Features log through the shared port |
| B. In `shared/` | Breaks "no business logic". Storage reaches client bundles |
| C. In `profile` (`callHistory`, `memory.ts:56`) | Other features cannot import it. Not cross-cutting |

Recommendation. A. The issues already fix it.

Measurements, all PENDING.
- **Order and filters.** 10,000 synthetic appends. Strict `seq` order, no gap, exact filters by actor and subject. PENDING.
- **Immutability.** Type test and runtime test. No update, no delete. PENDING.
- **Append latency.** p95 for the file adapter. Threshold to be set before the run. PENDING.
- **Cap.** Append at the cap gives `full`. No entry dropped. PENDING.

### 3. Peter Parker documents location

Fixed by #161: documents are fixtures in `features/profile`, as a `documents` field with text in TypeScript modules.

| Option | Note |
|---|---|
| A. `features/profile`, TypeScript fixtures | Profile owns Peter Parker. Client components import it (`app/src/app/chat/home-memory.tsx:3`) |
| B. Fixture files read at runtime | Needs `fs` in a client-imported package |
| C. New documents package | Rebuilds the vault |
| D. In `shared/` | Wrong owner |

Recommendation. A. The issue already fixes it.

Measurements, all PENDING.
- **Identifier guard.** Every document text passes the guard at `memory.ts:65`. 0 matches. PENDING.
- **Bundle impact.** Chat route chunk size before and after. Threshold set by Spidey. PENDING.
- **Readability.** Steve reads every document by id. PENDING.
- **Additive change.** Existing profile tests and app consumers stay green. PENDING.

### 4. Allowed sources

Fixed by #155: a typed allowed-sources list in `features/insights`, exported from the index.

| Option | Note |
|---|---|
| A. Typed `as const` list in `features/insights` | `SourceId` derived from it. Compile-time guard |
| B. JSON config file | No compile-time guard |
| C. In `shared/` | Wider than the one consumer |

Recommendation. A. The issue already fixes it. Candidates are public, free, with a direct URL, verifiable in one click. They are public health bodies (D lists them, Spidey approves) and the lab report itself for the copied range.

Measurements, all PENDING.
- **One click.** Open each URL by hand. Reaches the cited content, no login, no paywall. Date recorded in the PR. PENDING.
- **Offline shape test.** https URL and unique id per entry. PENDING.
- **Zero unsourced claims.** Compile error plus a test over all profile biomarkers. PENDING.
- **Diagnostic words.** 0 hits from a reviewed list. The method is a natural-language check, not a regex, and needs Spidey's approval. PENDING.

### External checks

- HealthKit schema check in #160 (`tooling/healthkit-validate.mjs`).
- HL7 FHIR validator check in #154 (Java validator).

Both go in the PR proof, not in `pnpm verify`. Offline feasibility is PENDING for both. #156 requires both to still pass.

## File overlap

Files that several PRs edit, in merge order.

| File | Issues, in merge order | Note |
|---|---|---|
| `pnpm-lock.yaml` | #146, #147, #149, #150, #152, #153, #160, #154, #155 | Every PR that adds a package or a workspace dependency. Regenerate after merging `origin/main` |
| `app/package.json` | #146, #147, #149 | Fixed sequence |
| `app/next.config.ts` | #146, #147, #149 | Fixed sequence |
| `shared/src/index.ts` | #158, #145 | #158 first, as #145 says |
| `shared/package.json` | #158 | Subpath export `./logger` |
| `features/reminders/src/contracts.ts` | #152 | `endAt?`. #159 must keep `Reminder` and `ReminderChannel` unchanged (`reminders-client.tsx:4`, `agenda-client.tsx:7-8`) |
| `features/profile/src/memory.ts` | #154, #161, #162 | Three parser edits in sequence. #154 and #161 are close in the order (#153, #160 sit between) |

#158 and #145 add no dependency, so they do not touch the lockfile.

## Split check

Each point from the first architect run is resolved by the final issues.

| Finding | Status | Resolved by |
|---|---|---|
| #148 deletes about 1,300 non-test lines | Resolved. Deleted code does not count toward the cap | #148, #143 |
| #152 over the cap, and no `endAt` | Resolved. #152 holds `endAt?` and model, scheduling, storage. Answer handling is split out | #152, #159 |
| #153 mixes generator, importer, validator and XML dependency | Resolved. Generator in #153, importer and validator in #160. XML library chosen by D in #160 | #153, #160 |
| #154 mixes panels, documents, history. Dependency on #153 had no reason | Resolved. Split into #154, #161, #162. #154 does not depend on #153 | #154, #161, #162 |
| #156 mixes test, code, docs | Resolved. #156 is test only. Docs refresh is #164 | #156, #164 |
| No owner for flag then propose to act | Resolved. Orchestrator in `app/src/journey/` | #163 |
| No logger | Resolved | #158 |
| `ActionLogWriter` port missing | Resolved | #145 |
| "Script" undefined | Resolved. Defined as a deterministic simulated dialogue | #150 |
| Glue location | Resolved. `app/src/journey/` | #151, #159, #163 |

### Still open

Real remaining risks. Sizes are estimates.

- **#145 is near the cap.** Three hand-rolled validators and the writer port. The issue text carries a split rule: split the observation contract if it goes over.
- **#155 may go over the cap.** Readings texts and the word-list check. The issue text carries a split rule.
- **Lockfile sequence.** Nine PRs may edit `pnpm-lock.yaml` (see File overlap). Two of them run close together if the order slips. Merge `origin/main` and regenerate before each push.
- **Shared `memory.ts`.** #154, #161 and #162 each edit the hand-rolled parser. A later PR must merge `origin/main` first.
- **`app/src/journey/` shared by #151, #159, #163, #156.** Four PRs create or extend files in one directory. Keep one file per subject.
- **Front PR.** #148 needs Spidey's OK. #146 and #147 wait on it.
- **Wording needs Spidey.** #155 readings texts and the word-list method.
- **External checks.** #154 and #160 depend on tools that may not run offline. PENDING.

## Gaps

The logger (#158), the `ActionLogWriter` port (#145), "script" (#150) and the glue location (#151, #159, #163) are closed. The open gaps are below.

- Open. No XML library is installed. #160 picks one.
- Open. `booking`, `agenda`, `reminders` and `profile` do not declare `@steve/shared` yet (see Stale facts).
- Open. No workspace entry for `action-log`, `health` or `insights` exists until #149, #153 and #155.
