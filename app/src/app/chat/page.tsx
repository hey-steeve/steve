import { returnHrefFor } from "../tabs";
import ChatPage from "./chat-page";

export default async function Page({ searchParams }: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, discuss } = await searchParams;
  return (
    <ChatPage mode="conversation" returnHref={returnHrefFor(from)} discussSleep={discuss === "sleep"} />
  );
}
