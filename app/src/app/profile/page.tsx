import { getT } from "../../i18n/server";
import { loadDemoPatientMemory } from "../../server/demo/profile";
import { scripted } from "../../server/view-models/provenance";
import { DetailTemplate } from "../../ui/templates";
import ProfileClient from "./profile-client";

export default async function ProfilePage() {
  const t = await getT();
  const profile = scripted({ memory: loadDemoPatientMemory() });
  return (
    <main>
      <DetailTemplate title={t("profile.title")} backHref="/" backLabel={t("common.back")}>
        <ProfileClient initialMemory={profile.memory} source={profile.source} />
      </DetailTemplate>
    </main>
  );
}
