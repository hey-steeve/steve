"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { pageMascots } from "../../chat/faces";
import { isMember, premiumFeatures, usePlan, type PremiumFeature } from "../../community/plan";
import { useCommunity } from "../../community/store";
import { isLocale, localeCookie, useLocale, useT } from "../../i18n";
import { agentStyleGroups, agentStyleStorageKey, defaultStyle, parseAgentStyle, previewLine } from "../../profile/agent-style";
import { memoryFacts } from "../../profile/memory-facts";
import type { PatientMemory } from "../../profile/store";
import { useProfileMemory } from "../../profile/use-profile-memory";
import { AgentStyle, ProfileDetails, ProfileEditor, ProfileMemory } from "../../ui/organisms";
import { AlanAppBar, AlanLogo, PlanSwitch } from "../challenges/community-ui";
import { LockIcon } from "../feature-shell";
import { ProfileChallenges, ProfileInvite } from "./profile-community";
import "./profile.css";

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
  const community = useCommunity();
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
        planLabel={t(member ? "profile.plan.member" : "profile.plan.free")}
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

      <section className="steve-card profile-demo" aria-label="Demo profile">
        <span className="steve-detail-secondary">Demo profile</span>
        <PlanSwitch plan={plan} />
      </section>

      <MembershipCard member={member} />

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
      <AlanAppBar plan={plan} berries={community.berries} />
      <ProfileInvite />
    </>
  );
}

const featureOrder: readonly PremiumFeature[] = ["memory", "booking-call", "phone-reminders", "berries"];

// What membership adds. Members see it all unlocked; a free account sees
// the same list in grey, so the value of Alan is plain.
function MembershipCard(props: { readonly member: boolean }) {
  return (
    <section
      className="steve-card profile-membership"
      data-member={props.member ? "" : undefined}
      aria-labelledby="profile-membership-title"
    >
      <div className="profile-membership-head">
        <AlanLogo size={40} />
        <span>
          <h2 id="profile-membership-title" className="steve-card-title">
            {props.member ? "All of Steve, with Alan" : "Upgrade to Steve + Alan"}
          </h2>
          <span className="steve-detail-secondary">
            {props.member ? "Included in your Alan health insurance." : "These features unlock with Alan."}
          </span>
        </span>
      </div>
      <ul className="profile-features">
        {featureOrder.map((id) => (
          <li key={id} data-locked={props.member ? undefined : ""}>
            <span className="profile-feature-mark" aria-hidden="true">
              {props.member ? "✓" : <LockIcon />}
            </span>
            <span>
              <strong>{premiumFeatures[id].title}</strong>
              <span>{premiumFeatures[id].detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
