import { pageMascots } from "../../chat/faces";
import { getT } from "../../i18n/server";
import { TabTemplate } from "../../ui/templates";
import { AppNav } from "../app-nav";
import ChallengesClient from "./challenges-client";

export default async function ChallengesPage() {
  const t = await getT();
  const title = t("nav.challenges");
  const hero = { title, date: t("challenges.tagline"), mascot: <img src={pageMascots.challenges} alt="" width={600} height={600} /> };
  return (
    <main className="ui-tab-screen">
      <div className="ui-tab-screen__status-bar" aria-hidden="true" />
      <TabTemplate hero={hero} nav={<AppNav current="/challenges" />}>
        <ChallengesClient />
      </TabTemplate>
    </main>
  );
}
