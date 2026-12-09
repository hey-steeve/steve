import type { EmergencyCalls } from "@steve/triage";
import { isLocale, type Locale } from "../i18n/config";

export const chatRequestLimits = {
  maxBodyBytes: 1_048_576,
  maxMessages: 40,
  maxMessageChars: 4_000,
} as const;

export interface ChatTurn {
  readonly role: "user" | "assistant";
  readonly content: string;
}

type ChatRequestTurn = ChatTurn & { readonly voice?: true };

export type ChatHttpResult =
  | {
      readonly status: 200;
      readonly body: {
        readonly reply: string;
        readonly mocked: boolean;
        readonly model: string;
        readonly calls?: EmergencyCalls;
      };
    }
  | {
      readonly status: 400;
      readonly body: { readonly error: string };
    }
  | {
      readonly status: 502;
      readonly body: {
        readonly error: string;
        readonly calls?: EmergencyCalls;
      };
    };

export type ChatReply =
  | {
      readonly kind: "ok";
      readonly reply: string;
      readonly mocked: boolean;
      readonly model: string;
      readonly calls?: EmergencyCalls;
    }
  | { readonly kind: "invalid" };

const mockPrefix = "[Simulated reply] ";
const mockModel = "mock";

export function parseChatMessages(body: unknown): readonly ChatTurn[] | null {
  if (!isRecord(body)) {
    return null;
  }
  const messages = field(body, "messages");
  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > chatRequestLimits.maxMessages
  ) {
    return null;
  }
  const turns: ChatRequestTurn[] = [];
  for (const item of messages) {
    const turn = parseTurn(item);
    if (turn === null) {
      return null;
    }
    turns.push(turn);
  }
  if (!isUserConversation(turns)) {
    return null;
  }
  return turns.map(({ role, content }) => ({ role, content }));
}

export function parseChatLocale(body: unknown): Locale | null {
  if (!isRecord(body)) {
    return "en";
  }
  const locale = field(body, "locale");
  if (locale === undefined) {
    return "en";
  }
  return isLocale(locale) ? locale : null;
}

export function clampAssistantContent(content: string): string {
  return clampText(content.trim(), chatRequestLimits.maxMessageChars);
}

export function mockChatResult(messages: readonly ChatTurn[]): ChatHttpResult {
  return {
    status: 200,
    body: { reply: mockReply(messages), mocked: true, model: mockModel },
  };
}

export function chatHttpResult(body: unknown): ChatHttpResult {
  const messages = parseChatMessages(body);
  if (messages === null || parseChatLocale(body) === null) {
    return { status: 400, body: { error: "Invalid request." } };
  }
  return mockChatResult(messages);
}

export function toProviderMessages(
  messages: readonly {
    readonly role: "user" | "agent" | "error";
    readonly content: string;
    readonly voice?: true;
  }[],
): readonly ChatRequestTurn[] {
  const turns: ChatRequestTurn[] = [];
  for (const message of messages) {
    if (message.role === "error") {
      continue;
    }
    const content =
      message.role === "user"
        ? message.content
        : clampAssistantContent(message.content);
    turns.push({
      role: message.role === "user" ? "user" : "assistant",
      content,
      ...(message.voice === true ? { voice: true } : {}),
    });
  }
  const capped =
    turns.length <= chatRequestLimits.maxMessages
      ? turns
      : turns.slice(turns.length - chatRequestLimits.maxMessages);
  return userConversation(capped);
}

export function parseChatReply(body: unknown): ChatReply {
  if (!isRecord(body)) {
    return { kind: "invalid" };
  }
  const reply = field(body, "reply");
  const mocked = field(body, "mocked");
  const model = field(body, "model");
  if (
    typeof reply !== "string" ||
    reply.length === 0 ||
    typeof mocked !== "boolean" ||
    typeof model !== "string" ||
    model.length === 0
  ) {
    return { kind: "invalid" };
  }
  const calls = parseChatCalls(body);
  if (calls === undefined) {
    return { kind: "ok", reply, mocked, model };
  }
  return { kind: "ok", reply, mocked, model, calls };
}

export function parseChatCalls(body: unknown): EmergencyCalls | undefined {
  return isRecord(body) ? parseCalls(field(body, "calls")) : undefined;
}

function isUserConversation(turns: readonly ChatRequestTurn[]): boolean {
  const first = turns[0];
  const last = turns[turns.length - 1];
  if (first?.role !== "user" || last?.role !== "user") {
    return false;
  }
  let previous = first;
  for (const turn of turns.slice(1)) {
    if (isSameRoleTextRun(previous, turn)) {
      return false;
    }
    previous = turn;
  }
  return true;
}

function userConversation(turns: readonly ChatRequestTurn[]): readonly ChatRequestTurn[] {
  const kept: ChatRequestTurn[] = [];
  for (const turn of turns) {
    const previous = kept[kept.length - 1];
    if (previous === undefined) {
      if (turn.role === "user") {
        kept.push(turn);
      }
      continue;
    }
    if (isSameRoleTextRun(previous, turn)) {
      kept[kept.length - 1] = turn;
      continue;
    }
    kept.push(turn);
  }
  return kept;
}

function isSameRoleTextRun(previous: ChatRequestTurn, turn: ChatRequestTurn): boolean {
  return previous.role === turn.role && previous.voice !== true && turn.voice !== true;
}

function parseTurn(item: unknown): ChatRequestTurn | null {
  if (!isRecord(item)) {
    return null;
  }
  const role = field(item, "role");
  const content = field(item, "content");
  if ((role !== "user" && role !== "assistant") || typeof content !== "string") {
    return null;
  }
  const trimmed = content.trim();
  if (trimmed.length === 0 || trimmed.length > chatRequestLimits.maxMessageChars) {
    return null;
  }
  return field(item, "voice") === true
    ? { role, content: trimmed, voice: true }
    : { role, content: trimmed };
}

function mockReply(messages: readonly ChatTurn[]): string {
  let asked = "";
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const turn = messages[index];
    if (turn !== undefined && turn.role === "user") {
      asked = turn.content;
      break;
    }
  }
  const lead = `${mockPrefix}You asked: `;
  const tail = ". I don't diagnose. In an emergency, call 15.";
  const room = chatRequestLimits.maxMessageChars - lead.length - tail.length;
  const echoed = clampText(asked, room).trimEnd();
  return `${lead}${echoed}${tail}`;
}

function clampText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const before = text.charCodeAt(maxChars - 1);
  const after = text.charCodeAt(maxChars);
  const splitsPair =
    before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  return text.slice(0, splitsPair ? maxChars - 1 : maxChars);
}

function parseCalls(value: unknown): EmergencyCalls | undefined {
  if (!Array.isArray(value) || (value.length !== 1 && value.length !== 2)) {
    return undefined;
  }
  const first = parseCall(value[0]);
  if (first === undefined) {
    return undefined;
  }
  if (value.length === 1) {
    if (first.number === "15") {
      return [{ type: "call", number: "15" }];
    }
    return [{ type: "call", number: "3114" }];
  }
  const second = parseCall(value[1]);
  if (second === undefined) {
    return undefined;
  }
  if (first.number === "15" && second.number === "3114") {
    return [
      { type: "call", number: "15" },
      { type: "call", number: "3114" },
    ];
  }
  if (first.number === "3114" && second.number === "15") {
    return [
      { type: "call", number: "3114" },
      { type: "call", number: "15" },
    ];
  }
  return undefined;
}

function parseCall(
  value: unknown,
): { readonly type: "call"; readonly number: "15" | "3114" } | undefined {
  if (!isRecord(value) || field(value, "type") !== "call") {
    return undefined;
  }
  const number = field(value, "number");
  if (number !== "15" && number !== "3114") {
    return undefined;
  }
  return { type: "call", number };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(record: Record<string, unknown>, key: string): unknown {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  return Reflect.get(record, key);
}
