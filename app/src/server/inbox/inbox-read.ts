/** Server only. Reads the Inbox page data from the demo runtime. */
import type { InboxData, InboxLinkedAppointment } from "../../app/inbox/inbox-data.ts";
import type { PendingReason } from "../../journey/pending-confirmations.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { scripted } from "../view-models/index.ts";

export type InboxView = InboxData;

/** These reasons name one existing appointment with the same reference. */
const linkedReasons: ReadonlySet<PendingReason> = new Set(["time-mismatch", "practitioner-mismatch"]);

async function readPending(demo: DemoRuntime): Promise<InboxView["pending"]> {
  try {
    return await demo.read(async (runtime) => {
      const view = await runtime.pendingConfirmations();
      const listed = runtime.agenda.list();
      const known = listed.status === "success" ? listed.value : [];
      const items = view.items.map((record) => {
        const reason = record.pendingReason;
        const match = reason !== undefined && linkedReasons.has(reason)
          ? known.find((entry) => entry.confirmation.reference === record.confirmation.reference)
          : undefined;
        const linked: InboxLinkedAppointment | undefined = match === undefined
          ? undefined
          : { practitionerName: match.practitioner.name, startsAt: match.startsAt, endsAt: match.endsAt };
        return scripted({
          id: record.id,
          startsAt: record.confirmation.startsAt,
          endsAt: record.confirmation.endsAt,
          ...(record.confirmation.practitionerName === undefined ? {} : { practitionerName: record.confirmation.practitionerName }),
          ...(reason === undefined ? {} : { reason }),
          ...(linked === undefined ? {} : { linked }),
        });
      });
      return { status: "ok" as const, count: view.count, items };
    });
  } catch {
    return { status: "error" };
  }
}

async function readReceived(demo: DemoRuntime): Promise<InboxView["received"]> {
  try {
    const result = await demo.read((runtime) => runtime.receivedDocuments());
    if (result.status !== "ok") return { status: "error" };
    return {
      status: "ok",
      items: result.items.map((item) =>
        scripted({ id: item.documentId, title: item.title ?? item.fileName, storedAt: item.storedAt }),
      ),
    };
  } catch {
    return { status: "error" };
  }
}

/** Each half fails alone: an error in one does not hide the other. */
export async function readInboxView(demo: DemoRuntime): Promise<InboxView> {
  const [pending, received] = await Promise.all([readPending(demo), readReceived(demo)]);
  return { pending, received };
}
