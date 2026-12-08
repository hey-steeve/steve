"use client";

import { useEffect, useRef, useState } from "react";
import { askAvatarSrc, pageMascots } from "../../chat/faces";
import { demoChallenges, demoFriend, demoHistory, demoRewards, type Challenge } from "../../community/demo";
import { alanAppStoreUrl, isMember, usePlan } from "../../community/plan";
import {
  addFriend,
  challengeById,
  challengeDay,
  challengeStatus,
  findPeople,
  friendsOf,
  joinChallenge,
  leaveChallenge,
  membershipFor,
  multiplierLabel,
  removeFriend,
  resetCommunity,
  rewardFor,
  teamMultiplier,
  updateCommunity,
  useCommunity,
} from "../../community/store";
import { useLocale, useT } from "../../i18n";
import { dateTimeLocales } from "../../i18n/config";
import { historyTeam } from "../../profile/challenge-history";
import {
  AlanAppLink, BerriesButton, ChallengeCard, ChallengeFriends, ChallengeHistory, CreateChallengeCard, FindChallengeTeamCard,
  PartnerChallengeList, RewardsList, RewardsWallet, SegmentedControl,
} from "../../ui/organisms";
import { EmptyState } from "../../ui/templates/empty-state";
import { challengeDate, challengeDaysLabel, challengeFriendsSummary, challengeStartLabel, challengeTeamsLabel } from "./challenges-view";
import { CreateSheet } from "./create-sheet";
import { Avatars, Berry, Eyebrow, PartnerLogo, TeamIcon } from "./community-ui";
// Remove in #286 when the remaining community UI moves off the feature shell styles.
import "../feature-shell.css";
import "./challenges.css";

const foundTeam = ["Inès", "Marc"] as const;

type Choice = "friend" | "team" | "solo";

export function teammatesFor(choice: Choice, challenge: Challenge): readonly string[] {
  if (choice === "friend" && challenge.friend !== undefined) return [challenge.friend];
  if (choice === "team") return foundTeam;
  return [];
}

type Section = "mine" | "discover" | "friends" | "rewards";
const sections = ["mine", "discover", "friends"] as const;
const mineViews = ["ongoing", "upcoming", "history"] as const;
type MineView = (typeof mineViews)[number];

export default function ChallengesClient() {
  const t = useT();
  const locale = useLocale();
  const state = useCommunity();
  const member = isMember(usePlan());
  const [joining, setJoining] = useState<Challenge | null>(null);
  const [section, setSection] = useState<Section>("mine");
  const [view, setView] = useState<MineView>("ongoing");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("section") === "amis") setSection("friends");
    if (params.get("section") === "recompenses") setSection("rewards");
    const id = params.get("join");
    const challenge = id === null ? undefined : challengeById(id);
    if (challenge !== undefined) {
      setSection("discover");
      setJoining(challenge);
    }
  }, []);

  const mine = state.joined.flatMap((membership) => {
    const challenge = challengeById(membership.challengeId, state);
    return challenge === undefined ? [] : [{ challenge, teammates: membership.teammates }];
  });
  const ongoing = mine.filter((item) => challengeStatus(item.challenge) === "ongoing");
  const upcoming = mine.filter((item) => challengeStatus(item.challenge) === "upcoming");
  const visibleChallenges = view === "ongoing" ? ongoing : upcoming;
  const open = demoChallenges.filter(
    (challenge) =>
      challengeStatus(challenge) !== "done" && !state.joined.some((item) => item.challengeId === challenge.id),
  );
  const [firstOpen] = open;
  const counts: Record<MineView, number> = {
    ongoing: ongoing.length,
    upcoming: upcoming.length,
    history: demoHistory.length,
  };

  function close() {
    // After joining, land on the list that now holds the new challenge.
    const joined = joining === null ? undefined : state.joined.find((item) => item.challengeId === joining.id);
    if (joining !== null && joined !== undefined) {
      setSection("mine");
      setView(challengeStatus(joining) === "upcoming" ? "upcoming" : "ongoing");
    }
    setJoining(null);
  }

  return (
    <>
      <div className="challenges-bar">
        <SegmentedControl
          label={t("nav.challenges")}
          selected={section === "rewards" ? null : section}
          options={sections.map((id) => ({ id, label: t(`challenges.section.${id}`) }))}
          onSelect={setSection}
        />
        <BerriesButton
          balance={member ? state.berries : null}
          lockedLabel={t("challenges.berries.locked")}
          pressed={section === "rewards"}
          label={member ? t("challenges.berries.label").replace("{berries}", String(state.berries)) : t("challenges.berries.lockedLabel")}
          glyph={<Berry />}
          onClick={() => setSection("rewards")}
        />
      </div>

      {section === "rewards" ? (
        <RewardsSection berries={state.berries} member={member} />
      ) : section === "mine" ? (
        <>
          <SegmentedControl
            variant="chips"
            label={t("challenges.section.mine")}
            selected={view}
            onSelect={setView}
            options={mineViews.map((id) => ({ id, label: t(`challenges.view.${id}`), count: counts[id] }))}
          />
          {view === "history" ? (
            <ChallengeHistory
              label={t("challenges.view.history")}
              locked={!member}
              items={demoHistory.map((item) => ({
                id: `${item.endedOn}:${item.title}`,
                title: item.title,
                detail: t("challenges.completed")
                  .replace("{date}", challengeDate(locale, item.endedOn, "short"))
                  .replace("{days}", String(item.days))
                  .replace("{team}", () => historyTeam(item.team, t)),
                earned: item.berries,
              }))}
            />
          ) : visibleChallenges.length === 0 ? (
            <EmptyState
              icon="trophy"
              title={t(`challenges.empty.${view}`)}
              actionLabel={t("challenges.empty.find")}
              onAction={() => setSection("discover")}
            />
          ) : (
            visibleChallenges.map(({ challenge, teammates }) => (
              <JoinedChallenge key={challenge.id} challenge={challenge} teammates={teammates} member={member} />
            ))
          )}
        </>
      ) : section === "friends" ? (
        <FriendsSection onJoin={setJoining} />
      ) : (
        <>
          <CreateChallengeCard
            title={t("challenges.create.title")}
            hint={t("challenges.create.hint")}
            createLabel={t("challenges.create.action")}
            onCreate={() => setCreating(true)}
          />
          <FindChallengeTeamCard
            title={t("challenges.team.title")}
            hint={t("challenges.team.hint")}
            glyph={<TeamIcon />}
            findTeamLabel={t("challenges.team.action")}
            onFindTeam={firstOpen === undefined ? undefined : () => setJoining(firstOpen)}
          />
          <PartnerChallengeList
            title={t("challenges.partners.title")}
            challenges={open.map((challenge) => {
              const { id, title, partner, days, startsOn, berries, teams, friend } = challenge;
              const duration = challengeDaysLabel(t, days);
              const start = challengeStartLabel(locale, t, startsOn, challengeDay(challenge));
              return {
                id, title, berries, logo: <PartnerLogo partner={partner} />,
                detail: `${partner.name} · ${duration} · ${start}`,
                teamsLabel: challengeTeamsLabel(t, teams),
                joinAriaLabel: t("challenges.partners.joinNamed").replace("{title}", () => title),
                friendLabel: friend === undefined ? undefined : t("challenges.partners.friend").replace("{friend}", () => friend),
              };
            })}
            berryGlyph={<Berry />}
            berriesLocked={!member}
            emptyLabel={t("challenges.partners.empty")}
            joinLabel={t("challenges.partners.join")}
            onJoin={(id) => setJoining(open.find((challenge) => challenge.id === id) ?? null)}
          />
        </>
      )}

      {section === "rewards" ? null : <AlanAppBar member={member} berries={state.berries} />}

      <button type="button" className="challenges-link challenges-reset" onClick={resetCommunity}>
        {t("challenges.reset")}
      </button>

      {joining === null ? null : <JoinSheet challenge={joining} member={member} onClose={close} />}
      {creating ? (
        <CreateSheet
          onClose={(created) => {
            setCreating(false);
            if (created === null) return;
            setSection("mine");
            setView(challengeStatus(created) === "upcoming" ? "upcoming" : "ongoing");
          }}
        />
      ) : null}
    </>
  );
}

function FriendsSection({ onJoin }: { readonly onJoin: (challenge: Challenge) => void }) {
  const t = useT();
  const locale = useLocale();
  const state = useCommunity();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const friends = friendsOf(state);
  const teammateList = new Intl.ListFormat(dateTimeLocales[locale]);

  return (
    <ChallengeFriends
      title={t("challenges.friends.title").replace("{count}", String(friends.length))}
      adding={adding} query={query} openId={openId}
      labels={{
        openSearch: t("challenges.friends.openSearch"), close: t("challenges.friends.close"),
        search: t("challenges.friends.search"), placeholder: t("challenges.friends.placeholder"),
        add: t("challenges.friends.add"), noMatch: t("challenges.friends.noMatch"), empty: t("challenges.friends.empty"),
        joined: t("challenges.friends.joined"), join: t("challenges.friends.join"),
      }}
      people={findPeople(state, query).map(({ id, name, city }) => ({
        id, name, city, avatar: <Avatars names={[name]} />,
        addLabel: t("challenges.friends.addNamed").replace("{name}", () => name),
      }))}
      friends={friends.map(({ id, name, done, challenges: entries }) => {
        const challenges = entries.flatMap(({ challengeId, teammates }) => {
          const challenge = challengeById(challengeId);
          if (challenge === undefined) return [];
          const ongoing = challengeStatus(challenge) === "ongoing";
          const withTeammates = t("challenges.friends.with").replace("{names}", () => teammateList.format(teammates));
          return [{
            id: challenge.id, title: challenge.title, ongoing,
            detail: teammates.length === 0 ? challenge.goal : `${challenge.goal} · ${withTeammates}`,
            status: ongoing ? t("challenges.friends.ongoing") : challengeStartLabel(locale, t, challenge.startsOn, challengeDay(challenge)),
            ...(membershipFor(state, challenge.id) === undefined && {
              join: {
                label: t("challenges.friends.joinNamed").replaceAll(/\{(title|name)\}/g, (key) => key === "{title}" ? challenge.title : name),
                onClick: () => onJoin({ ...challenge, friend: name }),
              },
            }),
          }];
        });
        return {
          id, name, challenges, avatar: <Avatars names={[name]} />,
          summary: challengeFriendsSummary(locale, t, challenges.length, challenges.filter(({ ongoing }) => ongoing).length, done),
          removeLabel: t("challenges.friends.remove").replace("{name}", () => name),
        };
      })}
      onToggleAdd={() => { setAdding((value) => !value); setQuery(""); }}
      onQueryChange={setQuery}
      onAdd={(id) => updateCommunity((current) => addFriend(current, id))}
      onToggleFriend={(id) => setOpenId((current) => current === id ? null : id)}
      onRemove={(id) => {
        setOpenId((current) => current === id ? null : current);
        updateCommunity((current) => removeFriend(current, id));
      }}
    />
  );
}

function AlanAppBar({ member, berries }: { readonly member: boolean; readonly berries: number }) {
  const t = useT();
  const plan = member ? "member" : "free";
  return (
    <AlanAppLink href={alanAppStoreUrl} target="_blank" rel="noopener noreferrer"
      logo={<img src="/brand/alan-logo.webp" alt="" width={36} height={36} />}
      title={t(`challenges.alanApp.${plan}.title`).replace("{berries}", String(berries))}
      detail={t(`challenges.alanApp.${plan}.detail`)} cta={t(`challenges.alanApp.${plan}.cta`)} />
  );
}

function RewardsSection({ berries, member }: { readonly berries: number; readonly member: boolean }) {
  const t = useT();
  const next = [...demoRewards].sort((a, b) => a.cost - b.cost).find((reward) => reward.cost > berries);
  const balance = member ? berries : null;
  const hint = !member ? t("challenges.wallet.lockedHint") : next === undefined ? t("challenges.wallet.allReady") :
    t("challenges.wallet.next").replace("{berries}", String(next.cost - berries)).replace("{title}", () => next.title);
  return (
    <>
      <RewardsWallet balance={balance} label={t(member ? "challenges.wallet.balance" : "challenges.wallet.membersOnly")}
        lockedTitle={t("challenges.wallet.lockedTitle")} hint={hint} glyph={<Berry />}
        mascot={<img src={pageMascots.rewards} alt="" width={600} height={600} />} />
      <AlanAppBar member={member} berries={berries} />
      <RewardsList title={t("challenges.rewards.title")}
        subtitle={t(member ? "challenges.rewards.alanApp" : "challenges.reward.premium")}
        items={demoRewards} balance={balance} readyLabel={t("challenges.rewards.ready")} glyph={<Berry />} />
    </>
  );
}

function JoinedChallenge({ challenge, teammates, member }: {
  readonly challenge: Challenge;
  readonly teammates: readonly string[];
  readonly member: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const today = challengeDay(challenge);
  const author = challenge.custom
    ? t("challenges.author.self")
    : t("challenges.author.partner").replace("{name}", () => challenge.partner.name);
  const teamLabel = member && teammates.length > 0 && !challenge.custom
    ? t("challenges.multiplier").replace("{multiplier}", new Intl.NumberFormat(locale).format(teamMultiplier))
    : undefined;
  return (
    <ChallengeCard
      label={t("challenges.card.label").replace("{title}", () => challenge.title)}
      title={challenge.title}
      detail={`${challenge.goal} · ${author}`}
      currentDay={today}
      teamLabel={teamLabel}
      progressLabel={today > 0
        ? t("challenges.progress").replace("{day}", String(today)).replace("{days}", String(challenge.days))
        : challengeStartLabel(locale, t, challenge.startsOn, today)}
      daysLabel={challengeDaysLabel(t, challenge.days)}
      days={Array.from({ length: challenge.days }, (_, index) => t("challenges.day").replace("{day}", String(index + 1)))}
      avatars={<Avatars names={[t("challenges.avatar.self"), ...teammates]} />}
      reward={challenge.custom ? { kind: "private", label: t("challenges.reward.private") }
        : member ? {
          kind: "prize", glyph: <Berry />,
          label: t("challenges.reward.prize").replace("{berries}", String(rewardFor(challenge, teammates))),
        } : { kind: "premium", label: t("challenges.reward.premium") }}
      leaveLabel={t("challenges.leave")}
      onLeave={() => updateCommunity((current) => leaveChallenge(current, challenge.id))}
    />
  );
}

type Line = { readonly from: "steve" | "me"; readonly text: string };

function openingLines(challenge: Challenge, member: boolean): readonly Line[] {
  const bonus = member
    ? `As a team, your Berries are multiplied by ${multiplierLabel().slice(1)}.`
    : "It’s easier to stick with it together. And with Alan, this challenge would earn you Berries.";
  if (challenge.friend !== undefined) {
    return [
      { from: "steve", text: `The “${challenge.title}” challenge starts Monday. ${challenge.friend} is doing it too. Want to do it together?` },
      { from: "steve", text: bonus },
    ];
  }
  return [
    { from: "steve", text: `The “${challenge.title}” challenge lasts ${challenge.days} days. Solo or as a team?` },
    { from: "steve", text: bonus },
  ];
}

function choiceLabel(choice: Choice, challenge: Challenge): string {
  if (choice === "friend") return `Yes, with ${challenge.friend ?? demoFriend.name}`;
  if (choice === "team") return "Find me a team";
  return "Solo for now";
}

export function JoinSheet(props: {
  readonly challenge: Challenge;
  readonly member: boolean;
  readonly onClose: () => void;
}) {
  const { challenge, member } = props;
  const [choice, setChoice] = useState<Choice | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const choices: readonly Choice[] = challenge.friend === undefined ? ["team", "solo"] : ["friend", "team", "solo"];
  const teammates = choice === null ? [] : teammatesFor(choice, challenge);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  function pick(next: Choice) {
    setChoice(next);
    updateCommunity((current) => joinChallenge(current, challenge.id, teammatesFor(next, challenge)));
  }

  const lines: Line[] = [...openingLines(challenge, member)];
  if (choice !== null) {
    lines.push({ from: "me", text: choiceLabel(choice, challenge) });
    if (choice === "team") {
      lines.push({ from: "steve", text: `I found ${foundTeam.join(" and ")}, who are doing this challenge near you too.` });
    }
  }
  const together = teammates.length > 0;

  return (
    <div className="challenges-sheet-layer">
      <button type="button" className="challenges-sheet-backdrop" aria-label="Close" tabIndex={-1} onClick={props.onClose} />
      <section className="challenges-sheet" role="dialog" aria-modal="true" aria-labelledby="challenges-sheet-title">
        <header className="challenges-sheet-head">
          <img src={askAvatarSrc} alt="" width={38} height={38} />
          <span>
            <strong id="challenges-sheet-title">Steve</strong>
            <span>{challenge.title}</span>
          </span>
          <button ref={closeRef} type="button" className="challenges-sheet-close" aria-label="Close" onClick={props.onClose}>
            ×
          </button>
        </header>
        <ol className="challenges-chat" aria-live="polite">
          {lines.map((line, index) => (
            <li key={index} className={`challenges-msg challenges-msg-${line.from}`}>
              {line.text}
            </li>
          ))}
          {choice === null ? null : (
            <>
              <li className="challenges-confirm">
                <Eyebrow tone="teal">You’re in</Eyebrow>
                <div className="challenges-between">
                  <span>
                    <strong>{challenge.title}</strong>
                    <span className="steve-detail-secondary">
                      {challenge.days} days
                      {member ? ` · ${rewardFor(challenge, teammates)} Berries to win` : " · Berries with Alan"}
                    </span>
                  </span>
                  <Avatars names={["Me", ...teammates]} />
                </div>
              </li>
              <li className="challenges-msg challenges-msg-steve">
                {together
                  ? "Got it. I’ll check in with you both every morning. And if you’re worn out one evening, we pause the challenge, no worries."
                  : "Got it. I’ll check in every morning. And if you’re worn out one evening, we pause the challenge, no worries."}
              </li>
            </>
          )}
        </ol>
        <div className="challenges-quick">
          {choice === null ? (
            choices.map((item) => (
              <button key={item} type="button" onClick={() => pick(item)}>
                {choiceLabel(item, challenge)}
              </button>
            ))
          ) : (
            <button type="button" className="challenges-quick-primary" onClick={props.onClose}>
              See my challenges
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
