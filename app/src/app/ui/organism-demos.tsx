"use client";

import { useState } from "react";
import { pageMascots } from "../../chat/faces";
import { demoChallenges, demoFriend, demoRewards, demoStartingBerries, demoStreakDays, referral } from "../../community/demo";
import { isMember, planLabels, plans, premiumFeatures, type Plan } from "../../community/plan";
import { useLocale, useT } from "../../i18n";
import { agentStyleGroups, defaultStyle, previewLine } from "../../profile/agent-style";
import { challengeHistory } from "../../profile/challenge-history";
import { memoryFacts } from "../../profile/memory-facts";
import { useProfileMemory } from "../../profile/use-profile-memory";
import { Button, CardSurface, Heading, Icon, IconChip, Text, TimePill } from "../../ui/atoms";
import { ListRow, StatCard } from "../../ui/molecules";
import { ActionPanel, AgentStyle, AlanAppLink, BerriesButton, CalendarActions, CardGrid, CardGridItem, ChallengeCard, ChallengeFriends, ChallengeHistory, ChallengeReset, CreateChallengeCard, CreateSheet, FindChallengeTeamCard, HeroHeader, JoinSheet, PartnerChallengeList, PillNav, ProfileChallenges, ProfileDetails, ProfileEditor, ProfileInvite, ProfileMembership, ProfileMemory, ProfilePlanSwitch, RewardsList, RewardsWallet, SegmentedControl, Sheet, AppointmentList, WeekStrip } from "../../ui/organisms";
import { challengeDaysLabel, challengeFriendsSummary, challengeTeamsLabel, openingLines } from "../challenges/challenges-view";
import { agendaAppointments } from "./agenda-fixtures";

const mascotAvatar = "/mascot/pfp-lavender-profile.webp";
const items = [
  { id: "home", href: "#shell", icon: "home" },
  { id: "agenda", href: "#shell-agenda", icon: "calendar" },
  { id: "documents", href: "#gallery-nav-documents", icon: "folder" },
  { id: "challenges", href: "#gallery-nav-challenges", icon: "trophy" },
] as const;
const center = { href: "#gallery-nav-steve" };
const activeStates = ["home", "agenda", "steve", "documents", "challenges", undefined] as const;
const weekDays = [7, 8, 9, 10, 11, 12, 13] as const;
const challengeSections = ["mine", "discover", "friends"] as const;
const challengeViews = ["ongoing", "upcoming", "history"] as const;
const berryGlyph = <span aria-hidden="true">🫐</span>;
const friendSearchDemo = { id: "sami", name: "Sami", city: "Paris" };

function demoAction() {}

export function OrganismDemos() {
  const t = useT();
  const locale = useLocale();
  const profile = useProfileMemory();
  const [style, setStyle] = useState(defaultStyle);
  const [demoPlan, setDemoPlan] = useState<Plan>("alan");
  const [inviteReady, setInviteReady] = useState(false);
  const [challengeSection, setChallengeSection] = useState<(typeof challengeSections)[number]>("mine");
  const [challengeView, setChallengeView] = useState<(typeof challengeViews)[number]>("ongoing");
  const [addingFriend, setAddingFriend] = useState(true);
  const [friendQuery, setFriendQuery] = useState("");
  const [openFriend, setOpenFriend] = useState<string | null>("lea");
  const [joinPreview, setJoinPreview] = useState<"closed" | "open" | "joined">("closed");
  const [createPreview, setCreatePreview] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftGoal, setDraftGoal] = useState("");
  const [draftDays, setDraftDays] = useState(7);
  const [draftStart, setDraftStart] = useState<"today" | "monday">("monday");
  const [draftInvite, setDraftInvite] = useState(false);
  const [rewardsPressed, setRewardsPressed] = useState(false);
  const demoMember = isMember(demoPlan);
  const rewardsBalance = demoMember ? demoStartingBerries : null;
  const demoPlanKey = demoMember ? "member" : "free";
  const history = challengeHistory(t);
  const challengeCounts = { ongoing: 1, upcoming: 0, history: history.length };
  const [challenge] = demoChallenges;
  const hero = {
    title: t("gallery.hero.title"),
    date: t("gallery.hero.date"),
    bigNumber: { value: String(2), caption: t("gallery.number.caption") },
    action: <a href="#shell-agenda">{t("gallery.button.agenda")} <Icon name="arrow-right" /></a>,
    mascot: <img alt="" src="/mascot/bubbles-hd.webp" />,
    avatarLink: { href: "#shell", label: t("nav.profile"), src: mascotAvatar },
  };
  const cards = (
    <CardGrid data-ui-preview="organisms/CardGridItem">
      <StatCard icon="folder" tone="lavender" title={t("gallery.stat.documents")} caption={t("gallery.stat.documentsCaption")} />
      <StatCard icon="mail" tone="peach" title={t("gallery.stat.inbox")} caption={t("gallery.stat.inboxCaption")} />
      <CardGridItem span="full">
        <ListRow icon="phone" tone="mint" title={t("gallery.listRow.book")} subtitle={t("gallery.listRow.subtitle")} onClick={demoAction} />
      </CardGridItem>
    </CardGrid>
  );
  const [selectedDay, setSelectedDay] = useState("7");
  const [doctor, dentist] = agendaAppointments(t, locale);
  const weekLabel = t("gallery.agenda.week");
  const appointmentLabel = t("gallery.agenda.appointments");
  const days = weekDays.map((day) => {
    const hasAppointments = day === 8 || day === 10;
    const count = t(hasAppointments ? "gallery.agenda.one" : "gallery.agenda.none");
    return {
      id: String(day), day: String(day), weekday: t(`gallery.agenda.weekday.${day}`),
      label: `${t(`gallery.agenda.day.${day}`)}, ${count}`, hasAppointments,
    };
  });
  const groups = [
    { id: "8", heading: t("gallery.agenda.day.8"), appointments: [doctor] },
    { id: "10", heading: t("gallery.agenda.day.10"), appointments: [dentist] },
  ];

  return (
    <>
      <CardSurface>
        <Heading level={2}>{t("gallery.hero")}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/HeroHeader">
          <HeroHeader headingLevel={3} {...hero} />
          <HeroHeader headingLevel={3} title={hero.title} bigNumber={{ caption: t("home.week.error") }} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.sheet")}</Heading>
        <div className="ui-gallery-stack ui-gallery-sheet" data-ui-preview="organisms/Sheet">
          <Sheet label={t("gallery.sheet.label")}><Text>{t("gallery.text.body")}</Text></Sheet>
          <Sheet><Text>{t("gallery.text.body")}</Text></Sheet>
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.pillNav")}</Heading>
        <div className="ui-gallery-pills">
          {activeStates.map((active) => (
            <div key={active ?? "none"} id={`gallery-nav-${active ?? "none"}`} data-ui-preview="organisms/PillNav">
              <PillNav items={items} center={center} active={active} />
            </div>
          ))}
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("reminders.followUp.title")}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/ActionPanel">
          <ActionPanel id="gallery-action-panel" title={t("reminders.followUp.title")} source="scripted" text={t("reminders.followUp.question")}
            actions={[
              { id: "yes", label: t("reminders.followUp.yes"), onClick: demoAction },
              { id: "no", label: t("reminders.followUp.no"), variant: "secondary", onClick: demoAction },
            ]} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.cardGrid")}</Heading>
        <div data-ui-preview="organisms/CardGrid">{cards}</div>
      </CardSurface>
      <section className="ui-gallery-stack">
        <Heading level={2}>{t("gallery.shell")}</Heading>
        <div className="ui-gallery-shell" id="shell">
          <HeroHeader headingLevel={3} {...hero} />
          <Sheet label={t("gallery.shell.appointment")}>
            <div id="shell-agenda"><Heading level={3}>{t("gallery.shell.appointment")}</Heading></div>
            <CardSurface>
              <div className="ui-gallery-appointment">
                <IconChip name="calendar" />
                <div><Heading level={4}>{t("gallery.shell.clinician")}</Heading><Text variant="caption">{t("gallery.shell.specialty")}</Text></div>
                <TimePill variant="soft" date={t("gallery.time.date")} time={t("gallery.time.morning")} />
              </div>
            </CardSurface>
            <CardGrid cards={[
              { href: "#gallery-nav-documents", icon: "folder", tone: "lavender", title: t("gallery.stat.documents"), caption: t("gallery.stat.documentsCaption") },
              { href: "#shell", icon: "mail", tone: "peach", title: t("gallery.stat.inbox"), caption: t("gallery.stat.inboxCaption"), badge: String(1) },
            ]} rows={[{ href: "#shell-agenda", icon: "phone", tone: "mint", title: t("gallery.listRow.book"), subtitle: t("gallery.listRow.subtitle") }]} />
          </Sheet>
          <PillNav items={items} center={center} active="home" />
        </div>
      </section>
      <CardSurface>
        <Heading level={2}>{weekLabel}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/WeekStrip">
          <WeekStrip days={days} selectedId={selectedDay} onSelect={setSelectedDay} label={weekLabel} />
          <WeekStrip days={days} label={weekLabel} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{appointmentLabel}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/AppointmentList">
          <AppointmentList groups={groups} headingLevel={3} />
          <AppointmentList groups={[]} title={t("gallery.agenda.card")} headingLevel={3} empty={{
            icon: "calendar", title: t("gallery.agenda.empty.title"), description: t("gallery.agenda.empty.description"),
          }} />
        </div>
      </CardSurface>
      <CardSurface>
        <div className="ui-gallery-stack" data-ui-preview="organisms/CalendarActions">
          <CalendarActions
            book={{ href: "/booking", title: t("agenda.book.title"), subtitle: t("agenda.book.subtitle") }}
            reminders={{ href: "/reminders", title: t("reminders.link.title"), subtitle: t("reminders.link.subtitle") }}
            sync={{ id: "gallery-calendar-sync", label: t("agenda.calendarSync.not-connected"), source: "scripted" }}
          />
        </div>
      </CardSurface>
      <section className="ui-gallery-stack">
        <Heading level={2}>{t("gallery.agenda.composition")}</Heading>
        <div className="ui-gallery-shell ui-gallery-agenda" id="agenda">
          <HeroHeader headingLevel={3} title={t("gallery.agenda.title")} date={t("gallery.agenda.range")}
            bigNumber={{ value: String(2), caption: t("gallery.agenda.count") }}>
            <WeekStrip days={days} selectedId="7" label={weekLabel} />
          </HeroHeader>
          <Sheet label={appointmentLabel}>
            <Heading level={3}>{appointmentLabel}</Heading>
            <AppointmentList groups={groups} headingLevel={4} />
            <ListRow icon="phone" tone="mint" title={t("gallery.agenda.book")} subtitle={t("gallery.agenda.bookSubtitle")} onClick={demoAction} />
          </Sheet>
          <PillNav items={[items[0], { ...items[1], href: "#agenda" }, items[2], items[3]]} center={center} active="agenda" />
        </div>
      </section>
      <section className="ui-gallery-stack" data-ui-preview="organisms/ProfileDetails">
        <Heading level={2}>{t("profile.title")}</Heading>
        <ProfileDetails
          identity={profile.memory.identity}
          planLabel={t("profile.plan.member")}
          source="scripted"
          preferences={profile.memory.preferences}
          onRemovePreference={profile.removePreference}
          onLocaleChange={demoAction}
        />
      </section>
      <div data-ui-preview="organisms/ProfileEditor">
        <ProfileEditor
          declaredHistory={profile.memory.declaredHistory}
          situation={profile.memory.identity.situation}
          source="scripted"
          feedback={profile.feedback}
          onClearFeedback={profile.clearFeedback}
          onAddPreference={profile.addPreference}
          onAddNote={profile.addNote}
        />
      </div>
      <div data-ui-preview="organisms/ProfilePlanSwitch">
        <ProfilePlanSwitch
          label={t("profile.plan.demo")}
          plan={demoPlan}
          options={plans.map((id) => ({
            id,
            label: planLabels[id],
            logo: isMember(id) ? <img src="/brand/alan-logo.webp" alt="" width={20} height={20} /> : null,
          }))}
          onSelect={setDemoPlan}
        />
      </div>
      <div id="gallery-membership" data-ui-preview="organisms/ProfileMembership">
        <ProfileMembership
          member={demoMember}
          title={t(`profile.membership.${demoPlanKey}.title`)}
          detail={t(`profile.membership.${demoPlanKey}.detail`)}
          logo={<img src="/brand/alan-logo.webp" alt="" width={40} height={40} />}
          features={[{ id: "memory", ...premiumFeatures.memory }]}
        />
      </div>
      <div data-ui-preview="organisms/AlanAppLink">
        <AlanAppLink
          href="#gallery-membership" target="_self" rel="noreferrer"
          logo={<img src="/brand/alan-logo.webp" alt="" width={36} height={36} />}
          title={t(`profile.alanApp.${demoPlanKey}.title`).replace("{berries}", String(200))}
          detail={t(`profile.alanApp.${demoPlanKey}.detail`)}
          cta={t(`profile.alanApp.${demoPlanKey}.cta`)}
        />
      </div>
      <div data-ui-preview="organisms/ProfileMemory">
        <ProfileMemory {...memoryFacts(profile.memory, false, t)} source="scripted"
          title={t("profile.memory.title")} description={t("profile.memory.description")}
          mascot={<img src="/mascot/thinking.webp" alt="" width={300} height={544} />} />
      </div>
      <div data-ui-preview="organisms/AgentStyle">
        <AgentStyle
          title={t("profile.agentStyle.title")}
          groups={agentStyleGroups(style, t, (key, value) => {
            setStyle((current) => ({ ...current, [key]: value }));
          }, t("profile.plan.withAlan"))}
          previewLabel={t("profile.agentStyle.example")}
          preview={previewLine(style, t)}
        />
      </div>
      <div data-ui-preview="organisms/ProfileChallenges">
        <ProfileChallenges
          title={t("profile.challenges.title")} completed={history.length}
          streak={t("profile.challenges.days").replace("{days}", String(demoStreakDays))}
          berries={demoMember ? demoStartingBerries : null}
          labels={{
            completed: t("profile.challenges.completed"), streak: t("profile.challenges.streak"),
            berries: t(demoMember ? "profile.challenges.berries" : "profile.challenges.berriesLocked"),
            ongoing: t("profile.challenges.ongoing"),
          }}
          ongoing={demoChallenges.slice(0, 1).map(({ id, title }) => ({
            id, title, team: t("profile.challenges.team").replace("{names}", demoFriend.name),
          }))}
          history={history}
        />
      </div>
      <div data-ui-preview="organisms/SegmentedControl">
        <SegmentedControl
          label={t("nav.challenges")}
          selected={challengeSection}
          onSelect={setChallengeSection}
          options={challengeSections.map((id) => ({ id, label: t(`challenges.section.${id}`) }))}
        />
        <SegmentedControl variant="chips" label={t("challenges.section.mine")} selected={challengeView}
          onSelect={setChallengeView}
          options={challengeViews.map((id) => ({ id, label: t(`challenges.view.${id}`), count: challengeCounts[id] }))} />
      </div>
      <div data-ui-preview="organisms/ChallengeCard">
        {challenge && (
          <ChallengeCard
            label={t("challenges.card.label").replace("{title}", () => challenge.title)}
            title={challenge.title} detail={challenge.goal}
            progressLabel={t("challenges.progress").replace("{day}", "2").replace("{days}", String(challenge.days))}
            daysLabel={challengeDaysLabel(t, challenge.days)}
            days={Array.from({ length: challenge.days }, (_, index) => t("challenges.day").replace("{day}", String(index + 1)))}
            currentDay={2} avatars={<Text variant="caption">{demoFriend.name}</Text>}
            reward={{ kind: "premium", label: t("challenges.reward.premium") }}
            leaveLabel={t("challenges.leave")} onLeave={demoAction}
          />
        )}
      </div>
      <div data-ui-preview="organisms/ChallengeHistory">
        <ChallengeHistory label={t("challenges.view.history")} locked={!demoMember}
          items={history.map(({ id, title, team, berries }) => ({ id, title, detail: team, earned: berries }))} />
      </div>
      <div data-ui-preview="organisms/CreateChallengeCard">
        <CreateChallengeCard title={t("challenges.create.title")} hint={t("challenges.create.hint")}
          createLabel={t("challenges.create.action")} onCreate={() => setCreatePreview(true)} />
      </div>
      <div data-ui-preview="organisms/CreateSheet" hidden={!createPreview}>
        <CreateSheet title={t("challenges.create.sheetTitle")} closeLabel={t("challenges.create.close")}
          onClose={() => setCreatePreview(false)}
          name={{ label: t("challenges.create.name"), placeholder: t("challenges.create.namePlaceholder"), value: draftName, maxLength: 40, onChange: setDraftName }}
          goal={{ label: t("challenges.create.goal"), placeholder: t("challenges.create.goalPlaceholder"), value: draftGoal, maxLength: 60, onChange: setDraftGoal }}
          groups={[
            { id: "duration", label: t("challenges.create.duration"), options: [3, 7, 14, 30].map((days) => ({
              id: days, label: challengeDaysLabel(t, days), pressed: draftDays === days, onSelect: () => setDraftDays(days),
            })) },
            { id: "start", label: t("challenges.create.start"), options: (["today", "monday"] as const).map((id) => ({
              id, label: t(`challenges.create.${id}`), pressed: draftStart === id, onSelect: () => setDraftStart(id),
            })) },
            { id: "friends", label: t("challenges.create.invite"), options: [
              { id: "lea", label: demoFriend.name, pressed: draftInvite, onSelect: () => setDraftInvite((value) => !value) },
            ] },
          ]}
          note={t("challenges.create.note")} submitLabel={t("challenges.create.submit")}
          onSubmit={() => setCreatePreview(false)} />
      </div>
      <div data-ui-preview="organisms/FindChallengeTeamCard">
        <FindChallengeTeamCard title={t("challenges.team.title")} hint={t("challenges.team.hint")} glyph={<Icon name="trophy" />}
          findTeamLabel={t("challenges.team.action")} onFindTeam={demoAction} />
      </div>
      <div data-ui-preview="organisms/PartnerChallengeList">
        <PartnerChallengeList title={t("challenges.partners.title")} berryGlyph={berryGlyph} berriesLocked={!demoMember}
          emptyLabel={t("challenges.partners.empty")} joinLabel={t("challenges.partners.join")} onJoin={demoAction}
          challenges={demoChallenges.slice(0, 1).map(({ id, title, partner, days, berries, teams }) => ({
            id, title, berries, logo: <Text variant="label">{partner.initials}</Text>,
            detail: `${partner.name} · ${challengeDaysLabel(t, days)} · ${t("challenges.start.tomorrow")}`,
            teamsLabel: challengeTeamsLabel(t, teams),
            joinAriaLabel: t("challenges.partners.joinNamed").replace("{title}", () => title),
            friendLabel: t("challenges.partners.friend").replace("{friend}", () => demoFriend.name),
          }))} />
      </div>
      <Button onClick={() => setJoinPreview("open")}>{t("challenges.partners.join")}</Button>
      <div data-ui-preview="organisms/JoinSheet" hidden={joinPreview === "closed"}>
        {challenge && <JoinSheet title={t("nav.steve")} subtitle={challenge.title}
          avatar={<img src={mascotAvatar} alt="" width={38} height={38} />}
          closeLabel={t("challenges.join.close")} doneLabel={t("challenges.join.done")}
          lines={[...openingLines(locale, t, challenge, null), ...(joinPreview === "joined"
            ? [{ id: "solo", from: "me" as const, text: t("challenges.join.choice.solo") }] : [])]}
          choices={[{ id: "solo", label: t("challenges.join.choice.solo") }]}
          onChoose={() => setJoinPreview("joined")} onClose={() => setJoinPreview("closed")}
          confirmation={joinPreview === "joined" ? {
            badge: t("challenges.join.confirmed"), title: challenge.title, days: challengeDaysLabel(t, challenge.days),
            berries: t("challenges.join.berries.free"), avatars: <Text>{demoFriend.initial}</Text>,
            closingLine: t("challenges.join.chat.closingSolo"),
          } : undefined} />}
      </div>
      <div data-ui-preview="organisms/ChallengeReset">
        <ChallengeReset label={t("challenges.reset")} onReset={demoAction} />
      </div>
      <div data-ui-preview="organisms/ChallengeFriends">
        <ChallengeFriends
          title={t("challenges.friends.title").replace("{count}", "1")}
          adding={addingFriend} query={friendQuery} openId={openFriend}
          labels={{
            openSearch: t("challenges.friends.openSearch"), close: t("challenges.friends.close"),
            search: t("challenges.friends.search"), placeholder: t("challenges.friends.placeholder"),
            add: t("challenges.friends.add"), noMatch: t("challenges.friends.noMatch"), empty: t("challenges.friends.empty"),
            joined: t("challenges.friends.joined"), join: t("challenges.friends.join"),
          }}
          people={[friendSearchDemo.name, friendSearchDemo.city].some((value) => value.toLowerCase().includes(friendQuery.trim().toLowerCase()))
            ? [{ ...friendSearchDemo, avatar: <Text variant="label">{friendSearchDemo.name.charAt(0)}</Text>,
              addLabel: t("challenges.friends.addNamed").replace("{name}", friendSearchDemo.name) }] : []}
          friends={[{ id: "lea", name: demoFriend.name, avatar: <Text variant="label">{demoFriend.initial}</Text>,
            summary: challengeFriendsSummary(locale, t, 1, 0, 6),
            challenges: challenge ? [{ id: challenge.id, title: challenge.title, detail: challenge.goal,
              ongoing: false, status: t("challenges.start.tomorrow") }] : [],
            removeLabel: t("challenges.friends.remove").replace("{name}", demoFriend.name) }]}
          onToggleAdd={() => { setAddingFriend(!addingFriend); setFriendQuery(""); }}
          onQueryChange={setFriendQuery} onAdd={demoAction} onRemove={demoAction}
          onToggleFriend={(id) => setOpenFriend(openFriend === id ? null : id)}
        />
      </div>
      <div data-ui-preview="organisms/BerriesButton">
        <BerriesButton balance={rewardsBalance} lockedLabel={t("challenges.berries.locked")} glyph={berryGlyph}
          label={demoMember ? t("challenges.berries.label").replace("{berries}", String(demoStartingBerries)) : t("challenges.berries.lockedLabel")}
          pressed={rewardsPressed} onClick={() => setRewardsPressed(!rewardsPressed)} />
      </div>
      <div data-ui-preview="organisms/RewardsWallet">
        <RewardsWallet balance={demoMember ? 400 : null} glyph={berryGlyph}
          label={t(demoMember ? "challenges.wallet.balance" : "challenges.wallet.membersOnly")}
          lockedTitle={t("challenges.wallet.lockedTitle")}
          hint={t(demoMember ? "challenges.wallet.allReady" : "challenges.wallet.lockedHint")}
          mascot={<img src={pageMascots.rewards} alt="" width={600} height={600} />} />
      </div>
      <div data-ui-preview="organisms/RewardsList">
        <RewardsList title={t("challenges.rewards.title")} balance={rewardsBalance} glyph={berryGlyph}
          subtitle={t(demoMember ? "challenges.rewards.alanApp" : "challenges.reward.premium")}
          items={demoRewards} readyLabel={t("challenges.rewards.ready")} />
      </div>
      <div data-ui-preview="organisms/ProfileInvite">
        <ProfileInvite
          title={t("profile.invite.title")} code={referral.code} shareLabel={t("profile.invite.share")}
          description={t("profile.invite.description").replace("{berries}", String(referral.berries))}
          summary={t("profile.invite.summary")
            .replace("{invited}", String(referral.invited))
            .replace("{finished}", String(referral.joined))}
          status={inviteReady ? t("profile.invite.ready") : null}
          onShare={() => setInviteReady(true)}
        />
      </div>
    </>
  );
}
