"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { isMember, premiumFeatures, usePlan, type PremiumFeature } from "../../community/plan";
import { useCommunity } from "../../community/store";
import { isLocale, localeCookie, useLocale, useT, type CatalogKey } from "../../i18n";
import { AgentStyleCard, MemoryCard } from "../../profile/home-memory";
import { createInMemoryProfileStore, type PatientMemory, type ProfileMutationError } from "../../profile/store";
import { ProfileDetails } from "../../ui/organisms";
import { AlanAppBar, AlanLogo, PlanSwitch } from "../challenges/community-ui";
import { CalendarIcon, ChevronRightIcon, LockIcon, UserIcon } from "../feature-shell";
import { ProfileChallenges, ProfileInvite } from "./profile-community";
import "./profile.css";

type ProfileSection = "history" | "edit" | null;

const mutationMessages: Record<ProfileMutationError, CatalogKey> = {
  "invalid-input": "profile.error.invalid",
  duplicate: "profile.error.duplicate",
  "not-found": "profile.error.missing",
  "limit-reached": "profile.error.limit",
};

export default function ProfileClient({
  initialMemory, source,
}: {
  initialMemory: PatientMemory;
  source: "scripted" | "live";
}) {
  const [store] = useState(() => createInMemoryProfileStore(initialMemory));
  const [memory, setMemory] = useState<PatientMemory>(() => store.get());
  const [section, setSection] = useState<ProfileSection>(null);
  const [newPreference, setNewPreference] = useState("");
  const [newNote, setNewNote] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; key: CatalogKey } | null>(null);
  const router = useRouter();
  const locale = useLocale();
  const t = useT();
  const plan = usePlan();
  const member = isMember(plan);
  const community = useCommunity();

  function changeLocale(value: string) {
    if (!isLocale(value) || value === locale) return;
    document.cookie = localeCookie(value);
    router.refresh();
  }

  function toggleSection(next: Exclude<ProfileSection, null>) {
    setSection((current) => (current === next ? null : next));
    setFeedback(null);
  }

  function handleAddPreference(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = store.addPreference(newPreference);
    if (!result.ok) {
      setFeedback({ kind: "error", key: mutationMessages[result.reason] });
      return;
    }
    setMemory(result.memory);
    setNewPreference("");
    setFeedback({ kind: "ok", key: "profile.preferences.added" });
  }

  function handleRemovePreference(preference: string) {
    const result = store.removePreference(preference);
    if (!result.ok) {
      setFeedback({ kind: "error", key: mutationMessages[result.reason] });
      return;
    }
    setMemory(result.memory);
    setFeedback({ kind: "ok", key: "profile.preferences.removed" });
  }

  function handleAddNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = store.addDeclaredNote(newNote);
    if (!result.ok) {
      setFeedback({ kind: "error", key: mutationMessages[result.reason] });
      return;
    }
    setMemory(result.memory);
    setNewNote("");
    setFeedback({ kind: "ok", key: "profile.note.saved" });
  }

  return (
    <>
      <ProfileDetails
        identity={memory.identity}
        planLabel={t(member ? "profile.plan.member" : "profile.plan.free")}
        source={source}
        preferences={memory.preferences}
        onRemovePreference={handleRemovePreference}
        onLocaleChange={changeLocale}
      />

      <section className="steve-card profile-demo" aria-label="Demo profile">
        <span className="steve-detail-secondary">Demo profile</span>
        <PlanSwitch plan={plan} />
      </section>

      <MembershipCard member={member} />

      <MemoryCard variant="profile" memory={memory} />
      <AgentStyleCard />

      <ProfileChallenges />
      <AlanAppBar plan={plan} berries={community.berries} />
      <ProfileInvite />

      <section className="steve-card" aria-label={t("profile.sections")}>
        <ul className="steve-row-list">
          <li>
            <button
              type="button"
              className="steve-row-button"
              aria-expanded={section === "history"}
              onClick={() => toggleSection("history")}
            >
              <CalendarIcon />
              <span>{t("profile.history.title")}</span>
              <span className="steve-row-chevron" aria-hidden="true">
                <ChevronRightIcon />
              </span>
            </button>
          </li>
        </ul>

        <button
          type="button"
          className="steve-btn-primary"
          aria-expanded={section === "edit"}
          onClick={() => toggleSection("edit")}
        >
          <UserIcon />
          <span>{t("profile.edit")}</span>
        </button>
      </section>

      {feedback === null ? null : (
        <p
          className={feedback.kind === "error" ? "steve-alert" : "steve-status"}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          {t(feedback.key)}
        </p>
      )}

      {section === "history" ? (
        <section className="steve-card" aria-labelledby="profile-history-title">
          <h2 id="profile-history-title" className="steve-card-title">
            {t("profile.history.title")}
          </h2>
          <p className="steve-detail-secondary">
            {t("profile.history.description")}
          </p>
          <ul className="profile-entry-list">
            {memory.declaredHistory.map((entry, index) => (
              <li key={`${entry.kind}-${index}`} className="profile-entry">
                {entry.kind === "note" ? (
                  <span>{entry.text}</span>
                ) : (
                  <>
                    <span className="steve-detail-primary">
                      {entry.practitioner.name} · {entry.specialty}
                    </span>
                    <span className="steve-detail-secondary">
                      {t("profile.history.seen").replace("{date}", () => entry.seenOn)} · {entry.reason}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {section === "edit" ? (
        <section className="steve-card" aria-labelledby="profile-edit-title">
          <h2 id="profile-edit-title" className="steve-card-title">
            {t("profile.edit")}
          </h2>
          <p className="steve-detail-secondary">{memory.identity.situation}</p>
          <form className="profile-form" onSubmit={handleAddPreference}>
            <div className="steve-field-group">
              <label className="steve-field-label" htmlFor="profile-new-preference">
                {t("profile.preferences.add")}
              </label>
              <input
                id="profile-new-preference"
                className="steve-input"
                value={newPreference}
                placeholder={t("profile.preferences.placeholder")}
                onChange={(event) => setNewPreference(event.target.value)}
              />
            </div>
            <button type="submit" className="steve-btn-primary">
              {t("profile.preferences.save")}
            </button>
          </form>
          <hr className="steve-divider" />
          <form className="profile-form" onSubmit={handleAddNote}>
            <div className="steve-field-group">
              <label className="steve-field-label" htmlFor="profile-new-note">
                {t("profile.note.label")}
              </label>
              <textarea
                id="profile-new-note"
                className="steve-textarea"
                value={newNote}
                placeholder={t("profile.note.placeholder")}
                onChange={(event) => setNewNote(event.target.value)}
              />
            </div>
            <button type="submit" className="steve-btn-secondary">
              {t("profile.note.add")}
            </button>
          </form>
        </section>
      ) : null}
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
