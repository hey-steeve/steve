"use client";

import { useEffect, useRef, useState } from "react";
import { askAvatarSrc, pageMascots } from "../../chat/faces";
import { communityToday, demoChallenges, demoFriend, demoHistory, demoRewards, type Challenge } from "../../community/demo";
import { alanAppStoreUrl, isMember, usePlan } from "../../community/plan";
import {
  addFriend,
  challengeById,
  challengeDay,
  challengeStatus,
  createChallenge,
  customDurations,
  findPeople,
  friendsOf,
  joinChallenge,
  leaveChallenge,
  membershipFor,
  nextMonday,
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
  AlanAppLink, BerriesButton, ChallengeCard, ChallengeFriends, ChallengeHistory, ChallengeReset, CreateChallengeCard, CreateSheet, FindChallengeTeamCard,
  JoinSheet, PartnerChallengeList, RewardsList, RewardsWallet, SegmentedControl,
} from "../../ui/organisms";
import { EmptyState } from "../../ui/templates/empty-state";
import { challengeDate, challengeDaysLabel, challengeFriendsSummary, challengeStartLabel, challengeTeamsLabel, choiceLabel, openingLines } from "./challenges-view";
import { Avatars, Berry, PartnerLogo, TeamIcon } from "./community-ui";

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
      <div className="ui-challenges-bar">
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

      <ChallengeReset label={t("challenges.reset")} onReset={resetCommunity} />

      {joining === null ? null : <JoinChallenge challenge={joining} member={member} onClose={close} />}
      {creating ? (
        <CreateChallenge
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

function JoinChallenge(props: {
  readonly challenge: Challenge;
  readonly member: boolean;
  readonly onClose: () => void;
}) {
  const { challenge, member, onClose } = props;
  const t = useT();
  const locale = useLocale();
  const [choice, setChoice] = useState<Choice | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const choices: readonly Choice[] = challenge.friend === undefined ? ["team", "solo"] : ["friend", "team", "solo"];
  const label = (id: Choice) => choiceLabel(t, id, challenge.friend ?? demoFriend.name);
  const teammates = choice === null ? [] : teammatesFor(choice, challenge);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pick(next: Choice) {
    setChoice(next);
    updateCommunity((current) => joinChallenge(current, challenge.id, teammatesFor(next, challenge)));
  }

  const lines = [...openingLines(locale, t, challenge, member ? teamMultiplier : null)];
  if (choice !== null) lines.push({ id: "choice", from: "me", text: label(choice) });
  if (choice === "team") lines.push({
    id: "team", from: "steve",
    text: t("challenges.join.chat.team").replace("{names}", () => new Intl.ListFormat(dateTimeLocales[locale]).format(teammates)),
  });

  return (
    <JoinSheet title={t("nav.steve")} subtitle={challenge.title}
      avatar={<img src={askAvatarSrc} alt="" width={38} height={38} />}
      closeLabel={t("challenges.join.close")} closeRef={closeRef} onClose={onClose}
      lines={lines} choices={choices.map((id) => ({ id, label: label(id) }))} onChoose={pick}
      doneLabel={t("challenges.join.done")}
      confirmation={choice === null ? undefined : {
        badge: t("challenges.join.confirmed"), title: challenge.title, days: challengeDaysLabel(t, challenge.days),
        berries: member
          ? t("challenges.join.berries.member").replace("{berries}", String(rewardFor(challenge, teammates)))
          : t("challenges.join.berries.free"),
        avatars: <Avatars names={[t("challenges.avatar.self"), ...teammates]} />,
        closingLine: t(teammates.length > 0 ? "challenges.join.chat.closingTeam" : "challenges.join.chat.closingSolo"),
      }}
    />
  );
}

function CreateChallenge({ onClose }: { readonly onClose: (created: Challenge | null) => void }) {
  const t = useT();
  const state = useCommunity();
  const friends = friendsOf(state);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [days, setDays] = useState<number>(7);
  const [startsOn, setStartsOn] = useState(nextMonday);
  const [friendIds, setFriendIds] = useState<readonly string[]>([]);
  const [invalid, setInvalid] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function toggleFriend(id: string) {
    setFriendIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function submit() {
    const result = createChallenge(state, { title, goal, days, startsOn, friendIds });
    if (result === null) {
      setInvalid(true);
      return;
    }
    updateCommunity(() => result.state);
    onClose(result.challenge);
  }

  const starts = { today: communityToday, monday: nextMonday() };

  return (
    <CreateSheet title={t("challenges.create.sheetTitle")} closeLabel={t("challenges.create.close")}
      onClose={() => onClose(null)} nameRef={nameRef}
      name={{ label: t("challenges.create.name"), placeholder: t("challenges.create.namePlaceholder"), value: title, maxLength: 40, onChange: setTitle }}
      goal={{ label: t("challenges.create.goal"), placeholder: t("challenges.create.goalPlaceholder"), value: goal, maxLength: 60, onChange: setGoal }}
      groups={[
        { id: "duration", label: t("challenges.create.duration"), options: customDurations.map((value) => ({
          id: value, label: challengeDaysLabel(t, value), pressed: days === value, onSelect: () => setDays(value),
        })) },
        { id: "start", label: t("challenges.create.start"), options: (["today", "monday"] as const).map((id) => ({
          id, label: t(`challenges.create.${id}`), pressed: startsOn === starts[id], onSelect: () => setStartsOn(starts[id]),
        })) },
        ...(friends.length === 0 ? [] : [{
          id: "friends", label: t("challenges.create.invite"), options: friends.map(({ id, name }) => ({
            id, label: name, pressed: friendIds.includes(id), onSelect: () => toggleFriend(id),
          })),
        }]),
      ]}
      note={t("challenges.create.note")} error={invalid ? t("challenges.create.error") : undefined}
      submitLabel={t("challenges.create.submit")} onSubmit={submit}
    />
  );
}
