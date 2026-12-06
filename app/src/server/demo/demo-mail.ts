/** Server only. Scripted inbox and vault for the demo. Synthetic data: no network, no live model, no text parsing. */
import { InMemoryInboxStorage, ScriptedInboundMessageClassifier, createInbox } from "@steve/inbox";
import type { MailGateway, MailGatewayRequest, MailGatewayResponse } from "@steve/inbox";
import { ScriptedSummarizer, createVault } from "@steve/vault";
import type { ScriptedSummaryScenario } from "@steve/vault";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createFileDocumentStorage } from "../persistence/document-file.ts";
import type { JourneyRuntimeOptions } from "../../journey/runtime.ts";
import { isSyntheticEmail } from "../../journey/send-recipients.ts";
import { demoAppointments } from "./demo-seeds.ts";

const practitioner = "Dr Synthetic Demo";

type CatalogEntry = { readonly mailId: string; readonly message: Readonly<Record<string, unknown>> };

const mail = (providerMessageId: string, subject: string): CatalogEntry => ({
  mailId: providerMessageId,
  message: {
    providerMessageId,
    from: "practice@example.test",
    to: "user@steve.example.test",
    subject,
    attachments: [],
    receivedAt: "2026-12-01T08:00:00+01:00",
  },
});

/** The only mails the scripted route accepts. Ids are fixed. */
export const scriptedMailCatalog: readonly CatalogEntry[] = [
  mail("demo-mail-confirmation-1", "Synthetic appointment confirmation"),
  mail("demo-mail-confirmation-2", "Synthetic appointment confirmation, second"),
  mail("demo-mail-confirmation-3", "Synthetic appointment confirmation, known"),
];

export const scriptedMailIds: readonly string[] = scriptedMailCatalog.map((entry) => entry.mailId);

export function findScriptedMail(mailId: string): Readonly<Record<string, unknown>> | undefined {
  return scriptedMailCatalog.find((entry) => entry.mailId === mailId)?.message;
}

const step = (reference: string, startsAt: string, endsAt: string) => ({
  type: "appointment-confirmation" as const,
  reference,
  startsAt,
  endsAt,
  practitionerName: practitioner,
});

/** Same reference, time and practitioner as the first seeded appointment: validating it links, no new location. */
const seeded = demoAppointments[0];
if (seeded === undefined) throw new Error("demo mail: no seeded appointment");
const knownStep = {
  type: "appointment-confirmation" as const,
  reference: seeded.confirmation.reference,
  startsAt: seeded.startsAt,
  endsAt: seeded.endsAt,
  practitionerName: seeded.practitioner.name,
};

/** Optional `<dataDir>/demo-summaries.json`. Missing or invalid file: no scripted summary. */
function summarizer(dataDir: string): ScriptedSummarizer {
  try {
    const parsed: ScriptedSummaryScenario[] = JSON.parse(readFileSync(join(dataDir, "demo-summaries.json"), "utf8"));
    return new ScriptedSummarizer(parsed);
  } catch {
    return new ScriptedSummarizer([]);
  }
}

const REMEMBERED = 100;

/** Demo gateway: sends nothing. Synthetic addresses get a "sent" answer, repeated per request id. */
export function createDemoMailGateway(now: () => Date): MailGateway {
  const seen = new Map<string, MailGatewayResponse>();
  return {
    async send(request: MailGatewayRequest): Promise<MailGatewayResponse> {
      if (!isSyntheticEmail(request.to)) return { status: "not-sent" };
      const first = seen.get(request.requestId);
      if (first !== undefined) return first;
      const response: MailGatewayResponse = {
        status: "sent", providerMessageId: `demo-${request.requestId}`, sentAt: now().toISOString(),
      };
      seen.set(request.requestId, response);
      if (seen.size > REMEMBERED) for (const oldest of seen.keys()) { seen.delete(oldest); break; }
      return response;
    },
  };
}

export function buildDemoMail(now: () => Date, dataDir: string): Pick<JourneyRuntimeOptions, "inbox" | "vault"> {
  const classifier = new ScriptedInboundMessageClassifier([
    { providerMessageId: "demo-mail-confirmation-1", steps: [step("DEMO-MAIL-1", "2026-12-08T09:00:00Z", "2026-12-08T09:30:00Z")] },
    { providerMessageId: "demo-mail-confirmation-2", steps: [step("DEMO-MAIL-2", "2026-12-09T14:00:00Z", "2026-12-09T14:30:00Z")] },
    { providerMessageId: "demo-mail-confirmation-3", steps: [knownStep] },
  ]);
  const inbox = createInbox({
    classifier,
    storage: new InMemoryInboxStorage(),
    mailGateway: createDemoMailGateway(now),
    clock: { now: () => now().toISOString() },
  });
  const vault = createVault({ storage: createFileDocumentStorage(join(dataDir, "vault")), now, summarizer: summarizer(dataDir) });
  return { inbox, vault };
}
