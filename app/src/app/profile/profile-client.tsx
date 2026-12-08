"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { pageMascots } from "../../chat/faces";
import { alanAppStoreUrl, isMember, planLabels, plans, premiumFeatures, setPlan, usePlan } from "../../community/plan";
import { useCommunity } from "../../community/store";
import { isLocale, localeCookie, useLocale, useT } from "../../i18n";
import { agentStyleGroups, agentStyleStorageKey, defaultStyle, parseAgentStyle, previewLine } from "../../profile/agent-style";
import { memoryFacts } from "../../profile/memory-facts";
import type { PatientMemory } from "../../profile/store";
import { useProfileMemory } from "../../profile/use-profile-memory";
import { AgentStyle, AlanAppLink, ProfileDetails, ProfileEditor, ProfileMembership, ProfileMemory, ProfilePlanSwitch } from "../../ui/organisms";
import { ProfileChallenges, ProfileInvite } from "./profile-community";
import "./profile.css";

const planOptions = plans.map((id) => ({
  id,
  label: planLabels[id],
  logo: isMember(id) ? <img src="/brand/alan-logo.webp" alt="" width={20} height={20} /> : null,
}));

const membershipFeatures = (["memory", "booking-call", "phone-reminders", "berries"] as const)
  .map((id) => ({ id, ...premiumFeatures[id] }));

export default function ProfileClient({
  initialMemory, source,
}: {
  initialMemory: PatientMemory;
  source: "scripted" | "live";
}) {
  const { memory, feedback, clearFeedback, addPreference, removePreference, addNote } = useProfileMemory(initialMemory);
  const router = useRouter();
  const locale = useLocale();
  const t = useT();
  const plan = usePlan();
  const member = isMember(plan);
  const planKey = member ? "member" : "free";
  const { berries } = useCommunity();
  const [style, setStyle] = useState(defaultStyle);

  useEffect(() => {
    try {
      setStyle(parseAgentStyle(window.localStorage.getItem(agentStyleStorageKey)));
    } catch {
      // Storage can be blocked; use the defaults until the person changes them.
    }
  }, []);

  const groups = agentStyleGroups(style, t, (key, value) => {
    const next = { ...style, [key]: value };
    setStyle(next);
    try {
      window.localStorage.setItem(agentStyleStorageKey, JSON.stringify(next));
    } catch {
      // The choice still holds in the current screen.
    }
  }, member ? undefined : t("profile.plan.withAlan"));

  function changeLocale(value: string) {
    if (!isLocale(value) || value === locale) return;
    document.cookie = localeCookie(value);
    router.refresh();
  }

  return (
    <>
      <ProfileDetails
        identity={memory.identity}
        planLabel={t(`profile.plan.${planKey}`)}
        source={source}
        preferences={memory.preferences}
        onRemovePreference={removePreference}
        onLocaleChange={changeLocale}
      />

      <ProfileEditor
        declaredHistory={memory.declaredHistory}
        situation={memory.identity.situation}
        source={source}
        feedback={feedback}
        onClearFeedback={clearFeedback}
        onAddPreference={addPreference}
        onAddNote={addNote}
      />

      <ProfilePlanSwitch label={t("profile.plan.demo")} plan={plan} options={planOptions} onSelect={setPlan} />

      <ProfileMembership
        member={member}
        title={t(`profile.membership.${planKey}.title`)}
        detail={t(`profile.membership.${planKey}.detail`)}
        features={membershipFeatures}
        logo={<img src="/brand/alan-logo.webp" alt="" width={40} height={40} />}
      />

      <ProfileMemory
        {...memoryFacts(memory, member, t)}
        title={t("profile.memory.title")}
        description={t("profile.memory.description")}
        mascot={<img src={pageMascots.memory} alt="" width={300} height={544} />}
        source={source}
      />
      <AgentStyle
        id="ton-steve"
        title={t("profile.agentStyle.title")}
        groups={groups}
        previewLabel={t("profile.agentStyle.example")}
        preview={previewLine(style, t)}
      />

      <ProfileChallenges />
      <AlanAppLink
        href={alanAppStoreUrl}
        target="_blank"
        rel="noreferrer"
        logo={<img src="/brand/alan-logo.webp" alt="" width={36} height={36} />}
        title={t(`profile.alanApp.${planKey}.title`).replace("{berries}", String(berries))}
        detail={t(`profile.alanApp.${planKey}.detail`)}
        cta={t(`profile.alanApp.${planKey}.cta`)}
      />
      <ProfileInvite />
    </>
  );
}
