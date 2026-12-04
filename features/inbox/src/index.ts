export { createInbox } from "./inbox.ts";
export { ScriptedInboundMessageClassifier } from "./scripted-classifier.ts";
export { InMemoryInboxStorage } from "./storage.ts";
export { ScriptedMailGateway } from "./scripted-mail-gateway.ts";
export { inboxLimits } from "./contracts.ts";
export type { InMemoryInboxStorageOptions } from "./storage.ts";
export type {
  ScriptedInboundMessageClassifierOptions,
  ScriptedInboundMessageScenario,
} from "./scripted-classifier.ts";
export type {
  ScriptedMailGatewayHistoryEntry,
  ScriptedMailGatewayOptions,
  ScriptedMailGatewayScenario,
  ScriptedMailGatewayStep,
} from "./scripted-mail-gateway.ts";
export type {
  AppointmentConfirmationClassification,
  AppointmentConfirmationReceivedEvent,
  CreateInboxOptions,
  DocumentReceivedEvent,
  Inbox,
  InboxAttachment,
  InboxClock,
  InboxError,
  InboxEvent,
  InboxProvenance,
  InboxStorage,
  InboundMessageClassification,
  InboundMessageClassifier,
  IngestMessageResult,
  MailGateway,
  MailGatewayRequest,
  MailGatewayResponse,
  NormalizedInboundMessage,
  OutboundClaimResult,
  ProcessedInboundRecord,
  ReportClassification,
  ScriptedInboundClassificationStep,
  SendDocumentError,
  SendDocumentRequest,
  SendDocumentResult,
  SentOutboundRecord,
  UnsupportedClassification,
} from "./contracts.ts";
