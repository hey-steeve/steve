import { demoModeOn } from "../../server/demo/demo-mode";
import { returnHrefFor } from "../tabs";
import ChatPage from "./chat-page";

export default async function Page({ searchParams }: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, discuss } = await searchParams;
  const fromLab = from === "lab";
  return (
    <ChatPage
      mode="conversation"
      returnHref={returnHrefFor(from)}
      discussSleep={!fromLab && discuss === "sleep"}
      labProposal={fromLab && demoModeOn()}
    />
  );
}
