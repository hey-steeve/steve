import {
  inboxLimits,
  type InboxAttachment,
  type NormalizedInboundMessage,
} from "./contracts.ts";

const timestampPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)$/;
const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const mimeTypePattern = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/;
const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:@+-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isBoundedNonBlankString(value: unknown, maximum: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maximum &&
    value.trim().length > 0
  );
}

function containsHeaderControl(value: string): boolean {
  return /[\r\n\0]/.test(value);
}

function isIdentifier(value: unknown, maximum: number): value is string {
  return (
    isBoundedNonBlankString(value, maximum) &&
    !containsHeaderControl(value) &&
    identifierPattern.test(value)
  );
}

export function isOutboundRequestId(value: unknown): value is string {
  return isIdentifier(value, inboxLimits.outboundRequestIdCharacters);
}

export function isProviderMessageId(value: unknown): value is string {
  return isIdentifier(value, inboxLimits.providerMessageIdCharacters);
}

export function isEmailAddress(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= inboxLimits.emailAddressCharacters &&
    !containsHeaderControl(value) &&
    emailPattern.test(value)
  );
}

function isHeaderText(value: unknown, maximum: number): value is string {
  return (
    isBoundedNonBlankString(value, maximum) &&
    !containsHeaderControl(value) &&
    !/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
  );
}

export function isTimestampWithTimezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 40) {
    return false;
  }
  const match = timestampPattern.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ];
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    daysInMonth !== undefined &&
    day >= 1 &&
    day <= daysInMonth &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    Number.isFinite(Date.parse(value))
  );
}

function copyUnknownArray(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const copy: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    copy.push(value[index]);
  }
  return copy;
}

function parseAttachment(value: unknown): InboxAttachment | undefined {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["id", "fileName", "mimeType", "bytes"])
  ) {
    return undefined;
  }

  const id = value["id"];
  const fileName = value["fileName"];
  const mimeType = value["mimeType"];
  const bytes = value["bytes"];

  if (
    !isIdentifier(id, inboxLimits.attachmentIdCharacters) ||
    !isBoundedNonBlankString(fileName, inboxLimits.attachmentFileNameCharacters) ||
    containsHeaderControl(fileName) ||
    fileName === "." ||
    fileName === ".." ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    !isBoundedNonBlankString(mimeType, inboxLimits.attachmentMimeTypeCharacters) ||
    containsHeaderControl(mimeType) ||
    !mimeTypePattern.test(mimeType) ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength === 0 ||
    bytes.byteLength > inboxLimits.attachmentBytes
  ) {
    return undefined;
  }

  return { id, fileName, mimeType, bytes: new Uint8Array(bytes) };
}

function parseAttachments(value: unknown): readonly InboxAttachment[] | undefined {
  const rawAttachments = copyUnknownArray(value);
  if (
    rawAttachments === undefined ||
    rawAttachments.length > inboxLimits.attachmentCount
  ) {
    return undefined;
  }
  const attachments: InboxAttachment[] = [];
  const attachmentIds = new Set<string>();
  let totalBytes = 0;
  for (const rawAttachment of rawAttachments) {
    const attachment = parseAttachment(rawAttachment);
    if (attachment === undefined || attachmentIds.has(attachment.id)) {
      return undefined;
    }
    attachmentIds.add(attachment.id);
    totalBytes += attachment.bytes.byteLength;
    if (totalBytes > inboxLimits.totalAttachmentBytes) {
      return undefined;
    }
    attachments.push(attachment);
  }
  return attachments;
}

export function parseNormalizedMessage(value: unknown): NormalizedInboundMessage | undefined {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "providerMessageId",
      "from",
      "to",
      "subject",
      "textBody",
      "attachments",
      "receivedAt",
    ])
  ) {
    return undefined;
  }

  const providerMessageId = value["providerMessageId"];
  const from = value["from"];
  const to = value["to"];
  const subject = value["subject"];
  const textBody = value["textBody"];
  const receivedAt = value["receivedAt"];
  const attachments = parseAttachments(value["attachments"]);

  if (
    !isProviderMessageId(providerMessageId) ||
    !isEmailAddress(from) ||
    !isEmailAddress(to) ||
    !isHeaderText(subject, inboxLimits.subjectCharacters) ||
    (textBody !== undefined &&
      (typeof textBody !== "string" || textBody.length > inboxLimits.textBodyCharacters)) ||
    !isTimestampWithTimezone(receivedAt) ||
    attachments === undefined
  ) {
    return undefined;
  }

  const snapshot = {
    providerMessageId,
    from,
    to,
    subject,
    attachments,
    receivedAt,
  };
  return textBody === undefined ? snapshot : { ...snapshot, textBody };
}

