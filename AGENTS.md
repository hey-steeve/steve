# Steve

Steve is a health agent that people phone. The agent handles orientation and care management. It never gives a diagnosis. The patient-facing 15 and 3114 wording lives in `app/src/app/api/chat/prompt-base.ts`, and `system-prompt.ts` imports those sentences. Triage carries the numbers as call data. Steve does not route to 112 or SOS Médecins. Doubt does not default to 15: when in doubt, ask one short question or recommend a consultation, never 15 by default.

The project is Alan AI Health Hack #2 on 28 Nov 2026.

Feature scopes live in `features/README.md` and in each feature README. Each feature package holds its code. Vault and inbox keep only their `README.md` files.

## Layout

`shared/` is the workspace package `@steve/shared`. A feature may import this package and no other workspace package. `shared/` holds typed contracts, the logger, design tokens, and the marmot avatar definition. It holds no business logic. The `@steve/shared` entry exports the conversation, directory, action-log, notification, and observation contracts, including `ActionLogWriter` and `parseObservation`. The logger is the subpath export `@steve/shared/logger` (`log`, `createLogger`). The `@steve/shared` entry imports its modules with a `.ts` extension so `app/` can bundle that source.

Mascot images live in `shared/assets/mascot/`.

The demo core is `@steve/shared`, `@steve/voice`, `@steve/conversation`, `@steve/triage`, and `@steve/booking`.

Each directory under `features/` with a `package.json` is one package. The packages are `@steve/voice`, `@steve/conversation`, `@steve/triage`, `@steve/directory`, `@steve/booking`, `@steve/agenda`, `@steve/profile`, `@steve/reminders`, `@steve/action-log`, `@steve/health`, and `@steve/insights`. The directories `features/vault/` and `features/inbox/` hold a `README.md` only. They are not workspace packages. `tooling/removed-features.test.ts` enforces this.

`@steve/voice` holds the in-app live-call primitives over xAI Realtime (`grok-voice-3.0`): session config, event parsing, the call-state reducer, and PCM16 helpers. The app hook `useLiveCall` is in `app/src/voice/use-live-call.ts`, with the live-call controller in `app/src/voice/live-call.ts`. Voice decides nothing. Twilio phone calls come later.

`@steve/conversation` runs one conversation, by voice or by text. Text means the app chat. SMS and email come later. The flow stays the same. Conversation greets, understands, and hands off. It does not triage. It does not book.

`@steve/triage` classifies one turn as emergency, consult, self-care, or need-info. It carries 15 and 3114 as call data. A timeout is need-info. It never diagnoses or prescribes.

`@steve/directory` finds practitioners by specialty, distance, and conventionnement in the public Annuaire Santé. It does not book.

`@steve/booking` receives a chosen practitioner, asks an injected `PracticeCaller` to contact the practice, and returns a confirmed or not-confirmed result. It tries at most 2 practitioners. Calls are simulated. The package has `ScriptedPracticeCaller` and makes no real phone call.

`@steve/agenda` is the patient calendar. It records a confirmed appointment only. It exports `.ics` and has a `CalendarGateway` port with `ScriptedCalendarGateway`. It has no Google Calendar adapter. Storage is in memory in the package. The server-only file adapter is `app/src/server/persistence/appointment-file.ts`. Reminders read the agenda.

`@steve/profile` stores patient memory: identity, declared history, preferences, and call history. It also holds lab Observations, DiagnosticReports, and synthetic documents. It does not interpret that memory.

`@steve/reminders` plans and dispatches appointment reminders and medication reminders, by simulated call or SMS, and only for appointments in the agenda. It is also the notifications package: planning, dispatch, storage, "done?" answers, and follow-up state.

`@steve/action-log` is the append-only log of what Steve, a simulated partner, and the user did. It implements the `ActionLogWriter` port from `@steve/shared`.

`@steve/health` makes and reads a mock Apple Health `export.xml` and computes the evolution of a measure.

`@steve/insights` turns shared `Observation` values into a sourced biomarker synthesis. It does not diagnose.

`app/src/journey/` is the server-only journey glue. `createJourneyRuntime` composes action-log, booking, agenda, and reminders through their public indexes and the file adapters in `app/src/server/persistence/`. `propose` turns an abnormal observation into a proposal. `acceptProposal` logs the user acceptance first, then books, registers the appointment, and plans the follow-up. A later `acceptProposal` on the same `proposalId` may retry when the last booking failed or is unconfirmed. A confirmed booking still returns `already accepted`.

`app/` is the workspace package `@steve/app`. It is the user app, the front. `/` redirects to `/chat`, the home. `app/` may import `@steve/shared`. It may import a feature only as `@steve/<feature>`, the package public index. It must not import a path into `features/*/src`. A feature must not import `app/`. `shared/` must not import `app/`.

Design tokens live in `shared/src/design-tokens.ts`. The set is Soft Companion, grouped into color, radius, space, shadow, and font. The primary color is `designTokens.color.primary`, `#5c59f3`. The marmot definition is `shared/src/mascot/marmot.json`, exported as `marmot` from `@steve/shared`. Its color is the primary token.

## Commands

Run `pnpm install` to install dependencies.

Run `pnpm verify` to lint, typecheck, test, and build. The command fails when any step fails.

Run `pnpm --filter @steve/voice test` to test one package. Put the package you changed in place of `@steve/voice`.

Run `pnpm --filter @steve/voice typecheck` to typecheck one package.

Use Node 24. The version is pinned in `.nvmrc`. CI uses that file.

## Rules

Import `@steve/shared` from a feature when you need a shared type or helper. Any other workspace import is an error. A relative import must stay inside that feature. `require()` follows the same limits.

When two features need the same type or helper, add it under `shared/` in its own pull request. Then import it from `@steve/shared`.

Do not import a feature from `shared/` by package name or by a relative path. `require()` follows the same limit.

Do not import `app/` from a feature or from `shared/`. From `app/`, import `@steve/shared` or a feature public index `@steve/<feature>`. Do not import a deep path into `features/*/src`. `require()` follows the same limits.

Do not call `console` in `shared/`, in a feature, or in `app/`. Call `log()` from `@steve/shared/logger`.

Validate feature inputs with Zod at a feature boundary only when that package already has Zod installed. Do not require that check at every boundary. A missing Zod check does not block a contributor pull request. Use only the parsed value. Reading the raw input again after validation is the validate-then-reread bug.

Use only synthetic data. Never put real health data in the repo.

Use one feature per branch. Change `shared/` on its own branch. The cross-boundary check flags a pull request that changes both `app/` and `shared/`. The `main-protection` ruleset requires the `app-shared-boundary` check. That check blocks the merge. Add the `cross-boundary` label when that mix is intentional.

Write docs, pull request text, and code comments in English. Write user-facing strings in the app in English. Steve speaks English in chat and on voice calls, whatever language the person uses. The 15 and 3114 call blocks are English and live in `app/src/app/api/chat/prompt-base.ts`. The reply checker still detects French spellings of the emergency numbers.

## Git rules

Do not force-push.

Do not rebase.

From your branch, run `git fetch origin` and then `git merge origin/main`. Keep the merge commit.

Roman is the reviewer and merge agent. Spidey's coding agent never merges.

Roman merges alone with `gh pr merge --squash --match-head-commit <sha>` once every condition below is met on the exact head commit. He adds `--admin` only when branch protection refuses that merge and both checks are green.

- Roman finds no Blocking item on that head commit.
- The `verify` check is green on that commit.
- The `app-shared-boundary` check is green on that commit.
- The pull request is not front/UI. Spidey gives his OK on a front/UI pull request, as defined in [Front/UI pull requests](#frontui-pull-requests).
- If the pull request changes safety copy (emergency wording, including `app/src/app/api/chat/emergency-templates.ts` and `app/src/app/api/chat/system-prompt.ts`), Spidey gives an explicit approval before merge.

Require a screenshot only when the change touches the UI. Otherwise, paste test output or command output that shows pass or fail.

## Stack

The skeleton uses TypeScript, pnpm, ESLint, and Vitest. The user app in `app/` uses Next.js. Node with Fastify, Zod, Postgres with Prisma, Twilio, and Langfuse are chosen and are not installed yet.

## Review guidelines

These rules apply to every automated review of a pull request: Codex code review on GitHub, and Roman, Spidey's review agent.

### Scope

- Review the diff of the pull request on its head commit.
- Do not run tests or builds for the review. CI is the proof: the `verify` and `app-shared-boundary` checks on the head commit.
- Go deep on `shared/`, triage, the system prompt, emergency wording, `.github/`, and this file. Stay light on UI, CSS, assets, and docs when CI is green.

### What is Blocking (P0 or P1)

Flag only these:

- A real bug.
- A security issue.
- Data loss or data corruption.
- Broken safety copy. See [Safety copy](#safety-copy).
- A red CI check on the head commit.

### What is never Blocking

Do not flag these:

- The pull request title, the body, the template sections, or the format of Proof.
- Style, nits, taste, or follow-ups.
- Issues that the pull request did not introduce.
- A latent gap that no current input triggers.

### Citations and fixes

- Cite `file:line` in a file that the pull request changes, on the head commit. Never cite a template or an unrelated file.
- Give a concrete fix for each Blocking item.
- Add a test only when it is a runnable check of a code fix: the test case that fails before the fix and passes after it.

### Safety copy

Safety copy is emergency wording, including `app/src/app/api/chat/emergency-templates.ts` and `app/src/app/api/chat/system-prompt.ts`.

- Flag every change to it, and state that it needs Spidey's explicit approval.
- Check it against `docs/safety-rules.md` and the opening of this file: 15 and 3114 only, no route to 112 or SOS Médecins, no 15 by default on doubt, no diagnosis.

### Front/UI pull requests

A front/UI pull request touches `*.tsx`, `*.css`, `app/src/app/`, or images under `docs/assets/` or `shared/assets/`.

- It needs Spidey's OK on the pull request before merge.
- Review its logic, not its look.

### Known bug classes

These classes came back in earlier reviews. Flag a new instance as P1.

- Emergency numbers: the classifier, the response data, and the spoken opening disagree on the calls or their order. A decision field is lost in mapping. A reply rewrite creates a forbidden number or deletes advice.
- Number and wording detectors: split, joined, Unicode, or negated spellings escape. Ordinary words, durations, decimals, or list markers read as emergency numbers. Curly and straight apostrophes give different results.
- Jev failures: a timeout, an HTTP error, a malformed body, or a late body rejection rejects the turn or forbids emergency numbers, instead of returning need-info.
- Triage context: assistant text enters the patient history. A character budget drops the most recent turns.
- Evals and the safety registry: a check passes on number presence, on a fallback-only reply, or with its guard removed. A test bypasses the production function. A registry row claims coverage that its verifier does not score.
- Voice live call: a missing or stale item id acts as a wildcard. Audio plays after close or flush, or ahead of a queued emergency. A forced emergency response deadlocks the queue. The mic stays open after an error. A realtime token reaches logs or call state, or a client module imports a server-only helper.
- Unbounded state: an in-memory log, a map, or an inbound frame has no size cap.

### Close the loop

When a finding belongs to a class that can recur, name the deterministic guard that blocks the whole class: a lint rule, a type, or a test table. A latent gap that no current input triggers is not a finding.

### Output

- Keep the review short: Blocking items only, one line each.
- When there is no Blocking item, say so in one line.
- No praise and no recap of the diff.
