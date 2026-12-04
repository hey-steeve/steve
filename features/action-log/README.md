# action-log

## Role

`action-log` is the one append-only log of what Steve, a simulated partner, and the user did.

## Does

- Appends an entry: actor, action, timestamp, outcome, related object. It implements the `ActionLogWriter` port from `@steve/shared`.
- Assigns `id` and a gapless `seq`.
- Reads entries back in `seq` order, by actor kind and by related object. Reads return copies.
- Redacts and caps `outcome.detail` (200 characters) before it is stored.
- Refuses an append at the cap with `{ kind: "full" }`. It never drops an entry.
- Ships an in-memory storage (`createInMemoryActionLogStorage`). The file storage that survives a restart is a server-only adapter in `app/src/server/persistence/`.

## Limits

- Single process, single writer. No lock across processes.
- Each append of the file storage reads the whole file: linear cost at the cap.

## Does not

- Has no update and no delete.
- Has no UI.
- Does not itself write entries for calls, booking, or notifications. Other packages write through the `ActionLogWriter` port.
- Does not import `node:fs`.

## Depends on

`@steve/shared` for the entry contract and the `ActionLogWriter` port.

## Check

`pnpm --filter @steve/action-log test`

`pnpm --filter @steve/action-log typecheck`
