# Steve

Steve is a health agent that people phone. The agent handles orientation and care management. It never gives a diagnosis. The patient-facing 15 and 3114 wording lives in `app/src/app/api/chat/prompt-base.ts`, and `system-prompt.ts` imports those sentences. Triage carries the numbers as call data. Steve does not route to 112 or SOS Médecins. Doubt does not default to 15: when in doubt, ask one short question or recommend a consultation, never 15 by default.

The project is Alan AI Health Hack #2 on 28 Nov 2026.

## Layout

`@steve/triage` classifies one turn as emergency, consult, self-care, or need-info. It carries 15 and 3114 as call data. A timeout is need-info. It never diagnoses or prescribes.

`@steve/insights` turns shared `Observation` values into a sourced biomarker synthesis. It does not diagnose.

Design tokens live in `shared/src/design-tokens.ts` and are grouped into `color`, `radius`, `space`, `shadow`, `font`, `hero`, `berry`, `radiusScale`, `spaceScale`, `typeScale`, `frost`, `elevation`, `motion`, `chip`, `demoTag`, and `contrastPairs`.

## Rules

Validate feature inputs with Zod at a feature boundary only when that package already has Zod installed. Do not require that check at every boundary. A missing Zod check does not block a contributor pull request. Use only the parsed value. Reading the raw input again after validation is the validate-then-reread bug.

Use only synthetic data. Never put real health data in the repo.

Use one feature per branch. Change `shared/` on its own branch. The cross-boundary check flags a pull request that changes both `app/` and `shared/`. The `main-protection` ruleset requires the `app-shared-boundary` check. That check blocks the merge. Add the `cross-boundary` label when that mix is intentional.

Write docs, pull request text, and code comments in English. User-facing strings in the app live in the locale catalogs under `app/src/i18n`. The default locale is `fr` and the second locale is `en`. Steve speaks English in chat and on voice calls, whatever language the person uses. The 15 and 3114 call blocks are English and live in `app/src/app/api/chat/prompt-base.ts`. The reply checker still detects French spellings of the emergency numbers. Safety copy and the chat emergency labels stay English and outside the catalogs until the French cutover (#289).

## Git rules

Do not force-push.

Do not rebase.

From your branch, run `git fetch origin` and then `git merge origin/main`. Keep the merge commit.

Roman is the reviewer and merge agent. Spidey's coding agent never merges.

Roman merges alone with `gh pr merge --squash --match-head-commit <sha>` once every condition below is met on the exact head commit. He adds `--admin` only when branch protection refuses that merge and both checks are green.

- Roman finds no Blocking item on that head commit.
- The `verify` check is green on that commit.
- The `app-shared-boundary` check is green on that commit.
- Since 2026-12-03, Capri gives the OK on front/UI pull requests in Spidey's place based on the screenshots. Roman then merges. See [Front/UI pull requests](#frontui-pull-requests).
- If the pull request changes safety copy (emergency wording, including `app/src/app/api/chat/emergency-templates.ts` and `app/src/app/api/chat/system-prompt.ts`), Spidey gives an explicit approval before merge.

Require a screenshot only when the change touches the UI. Otherwise, paste test output or command output that shows pass or fail.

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

- Since 2026-12-03, Capri gives the OK on front/UI pull requests in Spidey's place based on the screenshots. Roman then merges.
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
