/** Client-safe props of the Inbox page. Plain data only: no server import. */
import type { PendingReason } from "../../journey/pending-confirmations.ts";

export type InboxSource = "live" | "scripted";

export type InboxLinkedAppointment = {
  readonly practitionerName: string;
  readonly startsAt: string;
  readonly endsAt: string;
};

export type InboxPendingItem = {
  readonly id: string;
  readonly practitionerName?: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reason?: PendingReason;
  readonly linked?: InboxLinkedAppointment;
  readonly source: InboxSource;
};

export type InboxReceivedItem = {
  readonly id: string;
  readonly title: string;
  readonly storedAt: string;
  readonly source: InboxSource;
};

export type InboxData = {
  readonly pending:
    | { readonly status: "ok"; readonly count: number; readonly items: readonly InboxPendingItem[] }
    | { readonly status: "error" };
  readonly received:
    | { readonly status: "ok"; readonly items: readonly InboxReceivedItem[] }
    | { readonly status: "error" };
};
