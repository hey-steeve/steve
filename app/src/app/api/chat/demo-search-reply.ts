import { demoSearchIntent } from "../../../chat/demo-search-intent";
import type { ChatTurn } from "../../../chat/request";
import { getDemoRuntime } from "../../../server/demo/demo-runtime.ts";
import { demoSlot } from "../../../server/demo/demo-slot.ts";

export async function demoSearchReply(messages: readonly ChatTurn[]): Promise<Response | undefined> {
  const users = messages.filter((message) => message.role === "user");
  if (!users.every((message) => demoSearchIntent(message.content) !== undefined)) return undefined;
  const intent = demoSearchIntent(users[users.length - 1]?.content ?? "");
  if (intent === undefined) return undefined;
  const { when } = intent;
  if (when === undefined) return Response.json({ directory: intent.filters });
  try {
    const { slot, window } = demoSlot(await getDemoRuntime().now(), when);
    return Response.json({ directory: intent.filters, demoSearch: { slot, window } });
  } catch {
    return Response.json({ directory: intent.filters });
  }
}
