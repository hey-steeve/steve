# inbox

## Role

`@steve/inbox` is the provider-independent email core for Steve. It validates
already normalized inbound messages, classifies appointment confirmations and
reports, returns typed events to an owning orchestrator, and sends authorized
documents through an injected mail gateway.

## Normalized email boundary

`ingestMessage` receives a normalized message from a future provider adapter.
Inbox does not download messages and does not parse raw MIME. A normalized
message contains a stable provider identifier, sender, Steve recipient,
subject, optional text body, bounded attachments, and a timezone-aware receipt
timestamp.

All fields and byte arrays are copied before use. Email validation is
deliberately bounded and practical; it does not claim complete RFC 5322
support. Addresses are not trimmed or silently rewritten. Newlines and control
characters are rejected in email header fields to prevent header injection.
Filenames are metadata only and are never used as filesystem paths.

## Inbound classification and events

`InboundMessageClassifier.classify` receives a defensive snapshot. Its return
value is untrusted and is validated as one of these discriminated results:

- `appointment-confirmation`, with a non-empty reference and ordered,
  timezone-aware start and end timestamps;
- `report`, with one or more identifiers that match attachments actually
  present on the normalized message;
- `unsupported`.

Classifier output must not contain a diagnosis, prescription, medical
interpretation, or inferred clinical conclusion. Unknown, ambiguous, or
structurally invalid output becomes an `unsupported` result with reason
`invalid-classifier-output`. That terminal outcome is recorded for
idempotence. A classifier exception instead returns the generic
`CLASSIFICATION_FAILURE` error and is not recorded, so the same provider
message can be retried.

Inbox returns events:

- `appointment-confirmation-received` preserves email provenance and sets
  `requiresOwnerValidation: true`. A confirmation email is not itself an
  Agenda entry. The owning integration must validate and convert it.
- `document-received` preserves provenance, copies the referenced attachment,
  and marks it `verification: "unverified"`. A received document is not a
  verified medical fact and its contents are not interpreted.

The stable provider message identifier makes ingestion idempotent. The storage
performs create-if-absent recording, so only one concurrent caller returns the
events. Storage and classifier exception details are contained and are never
included in public errors.

A second `ingestMessage` with the same `providerMessageId` returns
`{ status: "duplicate" }` and no events, so the journey must save the events
from the first receipt. `CreateInboxOptions.mailGateway` is optional. When no
gateway is configured, `sendDocument` returns `not-sent` with
`GATEWAY_UNAVAILABLE`.

## Scripted inbound classification

`ScriptedInboundMessageClassifier` is an in-memory test adapter. It provides
deterministic classification without an LLM, email provider, network request,
raw MIME parser, timer, or worker. Scenarios are keyed by the normalized
message `providerMessageId`, and each valid call consumes exactly one step.

When this classifier is passed to `createInbox`, a `failure` step becomes a
generic `CLASSIFICATION_FAILURE`. Inbox does not mark that message as
processed, so a retry consumes the next step. A resulting confirmation event
still has `requiresOwnerValidation: true`; scripted classification does not
turn an email confirmation directly into an Agenda entry.

At classification time, every scripted report identifier must be present on
the received normalized message. If any identifier is absent, the adapter
returns `unsupported`; it never creates a document event itself. `createInbox`
alone converts a valid report into `document-received` events, and those
documents remain `verification: "unverified"`.

Unknown provider message identifiers and exhausted step sequences both return
`{ type: "unsupported" }`. A `failure` step throws a fixed generic error. All
valid classification calls, including failures, unknown messages, and calls
after exhaustion, are recorded in order before the step is executed.

## Authorized document delivery

`sendDocument` requires a stable request identifier, a valid practitioner
email address, a valid subject, at least one valid attachment, and exactly this
explicit signal from the owning orchestrator:

```ts
authorization: { authorized: true }
```

This signal is only a precondition at the Inbox boundary. It is not user
authentication, access control, consent proof, or practitioner verification.
A production owner must implement those controls before calling Inbox.

Inbox sends only through `MailGateway`. It passes a defensive snapshot and the
stable request identifier, validates the gateway response, contains provider
exceptions, and returns `sent` or `not-sent`. It never reports `sent` after a
gateway rejection, exception, or invalid response.

The storage reserves an outbound request before the gateway call. A completed
duplicate returns its recorded result without another gateway call; a
concurrent duplicate returns `REQUEST_IN_PROGRESS`. A live gateway must also
use `requestId` as its provider idempotency key because a provider may perform
the send before throwing or returning an invalid response. If the gateway
confirms delivery but recording that result fails, Inbox truthfully returns
`sent` with `tracking: "unavailable"` and leaves the reservation in place to
avoid an automatic duplicate send.

## Scripted document delivery

`ScriptedMailGateway` is an in-memory test adapter. It simulates deterministic
gateway responses without delivering an email or using a network request,
email provider, timer, or worker. Scenarios are keyed by the stable outbound
`requestId`, and each valid gateway call consumes at most one ordered step.

- `sent` returns a valid sent gateway response.
- `not-sent` returns `{ status: "not-sent" }`.
- `failure` throws a fixed generic error.

Unknown request identifiers and exhausted scenarios both return `not-sent`.
Every valid call is added to history before its step executes, including calls
that fail or return `not-sent`.

When the adapter is used with `createInbox`, Inbox converts `not-sent` to
`GATEWAY_REJECTED` and `failure` to `DELIVERY_FAILURE`. A definite gateway
`not-sent` releases the outbound reservation, so a retry can consume the next
scripted step. A gateway exception or invalid response leaves the reservation
pending, so a retry with the same `requestId` returns `REQUEST_IN_PROGRESS`
and does not call the gateway again. After a successful response is recorded, the
Inbox storage deduplicates another request with that identifier without
calling the gateway again. The adapter supplements this core idempotence; it
does not replace a production provider idempotency guarantee.

## Attachment bounds

Limits: see `inboxLimits` in `src/contracts.ts`.

Accepted metadata does not prove that a document is safe or that its bytes
match its declared MIME type. Inbox never executes, renders, interprets, or
writes attachment contents to disk.

## Storage and data handling

`InboxStorage` owns inbound create-if-absent records and outbound reservation,
completion, and release operations. `InMemoryInboxStorage` is process-local,
bounded, refuses silent replacement, and copies records on write and read.
Production adapters must provide equivalent atomic semantics.

## Current limitations

- MIME parsing, provider downloads, real email providers, and real Steve email
  addresses are not implemented.
- Authentication, authorization, consent, tenant isolation, encryption,
  malware scanning, retention policies, and persistent storage are not
  implemented.
- The explicit outbound authorization signal is not a security boundary.
- Inbox does not verify sender identity or that a message is genuinely from a
  practice.
- Inbox does not inspect attachment bytes or prove that MIME metadata is true.
- Inbox does not diagnose, prescribe, medically interpret documents, book
  appointments, or create reminders.
- The in-memory adapter is suitable only for tests and local integration. No
  real or sensitive data should be provided to this milestone.
- The scripted mail gateway never delivers a real email and is not a
  production provider adapter.
- The scripted classifier is not a production classifier and performs no
  language understanding or medical interpretation.

