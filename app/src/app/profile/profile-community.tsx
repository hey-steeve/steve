"use client";

import { useState } from "react";
import { demoStreakDays, referral } from "../../community/demo";
import { isMember, usePlan } from "../../community/plan";
import { challengeById, recordInvite, updateCommunity, useCommunity } from "../../community/store";
import { useT } from "../../i18n";
import { challengeHistory } from "../../profile/challenge-history";
import { ProfileChallenges as Challenges, ProfileInvite as Invite } from "../../ui/organisms";

export function ProfileChallenges() {
  const t = useT();
  const state = useCommunity();
  const member = isMember(usePlan());
  const history = challengeHistory(t);
  const ongoing = state.joined.flatMap(({ challengeId, teammates }) => {
    const challenge = challengeById(challengeId, state);
    if (!challenge) return [];
    const team = teammates.length
      ? t("profile.challenges.team").replace("{names}", teammates.join(t("profile.challenges.and")))
      : t("profile.challenges.solo");
    return [{ id: challengeId, title: challenge.title, team }];
  });

  return (
    <Challenges
      title={t("profile.challenges.title")}
      completed={history.length}
      streak={t("profile.challenges.days").replace("{days}", String(demoStreakDays))}
      berries={member ? state.berries : null}
      labels={{
        completed: t("profile.challenges.completed"),
        streak: t("profile.challenges.streak"),
        berries: t(member ? "profile.challenges.berries" : "profile.challenges.berriesLocked"),
        ongoing: t("profile.challenges.ongoing"),
      }}
      ongoing={ongoing}
      history={history}
    />
  );
}

export function ProfileInvite() {
  const t = useT();
  const state = useCommunity();
  const [status, setStatus] = useState<"ready" | "cancelled" | null>(null);
  const berries = String(referral.berries);

  async function share() {
    const text = t("profile.invite.message").replace("{code}", referral.code).replace("{berries}", berries);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: t("app.name"), text });
      } else {
        await navigator.clipboard.writeText(text);
      }
      updateCommunity(recordInvite);
      setStatus("ready");
    } catch {
      setStatus("cancelled");
    }
  }

  return (
    <Invite
      title={t("profile.invite.title")}
      description={t("profile.invite.description").replace("{berries}", berries)}
      code={referral.code}
      shareLabel={t("profile.invite.share")}
      summary={t("profile.invite.summary")
        .replace("{invited}", String(referral.invited + state.invited))
        .replace("{finished}", String(referral.joined))}
      status={status === null ? null : t(`profile.invite.${status}`)}
      onShare={() => void share()}
    />
  );
}
