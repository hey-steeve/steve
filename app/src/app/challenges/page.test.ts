// @vitest-environment happy-dom

import { within } from "@testing-library/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoChallenges } from "../../community/demo";
import { alanAppStoreUrl, setPlan } from "../../community/plan";
import { joinChallenge, resetCommunity, updateCommunity } from "../../community/store";
import { createTranslator, LocaleProvider, type Locale } from "../../i18n";
import ChallengesPage from "./page.js";

const preference = vi.hoisted(() => vi.fn<() => Locale>());
vi.mock("../../i18n/server", () => ({
  getT: async () => createTranslator(preference()),
}));
vi.mock(import("../../community/demo"), async (importOriginal) => {
  const demo = await importOriginal();
  return {
    ...demo,
    demoChallenges: demo.demoChallenges.map((challenge) =>
      challenge.id === "five-a-day" ? { ...challenge, days: 1, teams: 1 } : challenge,
    ),
  };
});

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const roots: Root[] = [];

beforeEach(() => {
  setPlan("alan");
  resetCommunity();
});

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});

async function mount(locale: Locale = "en"): Promise<HTMLDivElement> {
  preference.mockReturnValue(locale);
  const page = await ChallengesPage();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(LocaleProvider, { locale, children: page }));
  });
  return container;
}

async function openSection(container: ParentNode, label: string) {
  const tab = [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent?.startsWith(label));
  if (!(tab instanceof HTMLButtonElement)) throw new Error(`Missing tab: ${label}`);
  await act(async () => tab.click());
}

function button(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(text));
  if (!(found instanceof HTMLButtonElement)) throw new Error(`Missing button: ${text}`);
  return found;
}

it.each([
  ["en", "Challenges", "Look after yourself, just not alone.", ["My challenges", "Discover", "Friends"]],
  ["fr", "Défis", "Prends soin de toi, à plusieurs.", ["Mes défis", "Découvrir", "Amis"]],
] as const)("renders the %s tab shell and its Steve shortcut", async (locale, title, tagline, sections) => {
  const view = await mount(locale);
  expect(view.querySelector("main .ui-tab-template h1")?.textContent).toBe(title);
  expect(view.querySelector(".ui-hero-header")?.textContent).toContain(tagline);
  const active = view.querySelector('.app-nav [aria-current="page"]');
  expect(active?.getAttribute("href")).toBe("/challenges");
  expect(active?.textContent).toBe(title);
  const steve = view.querySelector(".app-nav .ui-pill-nav__steve");
  expect(steve?.getAttribute("aria-label")).toBe("Steve");
  expect(steve?.getAttribute("href")).toBe("/chat?from=challenges");
  const tablist = view.querySelector('.challenges-bar [role="tablist"]');
  expect(tablist?.getAttribute("aria-label")).toBe(title);
  expect(Array.from(tablist?.querySelectorAll('[role="tab"]') ?? [], (tab) => tab.textContent)).toEqual(sections);
});

it("keeps the Challenges screen shell and hero mascot dimensions", async () => {
  const view = await mount("en");
  const screen = view.firstElementChild;
  expect(screen?.matches("main.ui-tab-screen")).toBe(true);

  const template = screen?.querySelector(':scope > .ui-tab-screen__status-bar[aria-hidden="true"] ~ .ui-tab-template');
  expect(template).toBeTruthy();
  const mascot = template?.querySelector(".ui-hero-header__mascot img");
  expect(mascot?.getAttribute("width")).toBe("600");
  expect(mascot?.getAttribute("height")).toBe("600");
});

it("lists partner challenges and the team finder", async () => {
  const view = await mount();
  expect(view.querySelector("h1")?.textContent).toBe("Challenges");
  expect(view.querySelector(".ui-hero-header__mascot img")?.getAttribute("src")).toBe("/mascot/running.webp");
  await openSection(view, "Discover");
  expect(view.textContent).toContain("Sleep 7 × 7");
  expect(view.textContent).toContain("No team?");
  expect(view.querySelectorAll(".ui-partner-challenges li button")).toHaveLength(4);
  expect(view.querySelector(".ui-partner-challenges .ui-partner-challenges__berries[data-locked]")).toBeNull();
});

it("clears the section tab selection when the Berries button opens Rewards", async () => {
  const view = await mount();
  const tablist = view.querySelector('.challenges-bar [role="tablist"]');
  const berries = view.querySelector<HTMLButtonElement>(".ui-berries-button");
  if (!tablist || !berries) throw new Error("Missing Challenges section controls");
  expect(tablist.querySelector('[aria-selected="true"]')?.textContent).toBe("My challenges");

  await act(async () => berries.click());

  expect(view.querySelector(".ui-rewards-list h2")?.textContent).toBe("Rewards");
  expect(berries.getAttribute("aria-pressed")).toBe("true");
  expect(Array.from(tablist.querySelectorAll('[role="tab"]'), (tab) => tab.getAttribute("aria-selected")))
    .toEqual(["false", "false", "false"]);
});

it("joins a challenge with a friend through Steve and multiplies the reward", async () => {
  const view = await mount();
  await openSection(view, "Discover");
  const first = within(view).getByRole("button", { name: "Join Sleep 7 × 7" });
  await act(async () => {
    first.click();
  });
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("missing join sheet");
  expect(sheet.textContent).toContain("Léa is doing it too");
  await act(async () => {
    button(sheet, "Yes, with Léa").click();
  });
  expect(sheet.textContent).toContain("You’re in");
  expect(sheet.textContent).toContain("150 Berries to win");
  expect(sheet.textContent).toContain("we pause the challenge");
  await act(async () => {
    button(sheet, "See my challenges").click();
  });
  expect(view.querySelector('[role="dialog"]')).toBeNull();
  // Sleep 7 × 7 starts on Monday, so it lands under Upcoming.
  expect(view.querySelector('.ui-segmented-control--chips [aria-selected="true"]')?.textContent).toBe("Upcoming 1");
  expect(view.querySelector(".ui-challenge-card")?.textContent).toContain("×1.5 as a team");
  expect(view.querySelector(".ui-challenge-card")?.textContent).toContain("Starts Monday 30 Nov");
  await openSection(view, "Discover");
  expect(view.querySelectorAll(".ui-partner-challenges li button")).toHaveLength(3);
});

it("lets Steve find a team when you have none", async () => {
  const view = await mount();
  await openSection(view, "Discover");
  await act(async () => {
    button(view, "Find me a team").click();
  });
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("missing join sheet");
  await act(async () => {
    button(sheet, "Find me a team").click();
  });
  expect(sheet.textContent).toContain("I found Inès and Marc");
});

it("splits my challenges into ongoing, upcoming and history", async () => {
  const view = await mount();
  expect(view.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("My challenges");
  expect(view.textContent).toContain("No ongoing challenge for now.");
  await openSection(view, "History");
  const rows = [...view.querySelectorAll(".ui-challenge-history li")].map((row) => row.textContent);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain("Completed 9 November");
  expect(rows[0]).toContain("+150");

  await openSection(view, "Discover");
  const join = within(view).getByRole("button", { name: "Join 10,000 steps a day" });
  await act(async () => join.click());
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("missing join sheet");
  await act(async () => button(sheet, "Solo for now").click());
  await act(async () => button(sheet, "See my challenges").click());
  expect(view.querySelector('.ui-segmented-control--chips [aria-selected="true"]')?.textContent).toBe("Ongoing 1");
  expect(view.querySelector(".ui-challenge-card")?.textContent).toContain("Day 8 of 14");
  expect(view.querySelectorAll('.ui-challenge-card__days li[data-state="done"]')).toHaveLength(7);
});

it("shows friends' challenges, joins one with them and adds a new friend", async () => {
  const view = await mount();
  await openSection(view, "Friends");
  expect(view.textContent).toContain("My friends · 3");
  const lea = [...view.querySelectorAll(".friends-head")].find((item) => item.textContent?.includes("Léa"));
  if (!(lea instanceof HTMLButtonElement)) throw new Error("missing Léa");
  await act(async () => lea.click());
  expect(view.querySelector(".friends-detail")?.textContent).toContain("Sleep 7 × 7");
  await act(async () => button(view, "Join them").click());
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("missing join sheet");
  await act(async () => button(sheet, "Yes, with Léa").click());
  await act(async () => button(sheet, "See my challenges").click());
  expect(view.querySelector(".ui-challenge-card")?.textContent).toContain("Sleep 7 × 7");

  await openSection(view, "Friends");
  await act(async () => button(view, "+ Add").click());
  const sami = [...view.querySelectorAll(".friends-row")].find((row) => row.textContent?.includes("Sami"));
  const add = sami?.querySelector("button");
  if (!(add instanceof HTMLButtonElement)) throw new Error("missing add button");
  await act(async () => add.click());
  expect(view.textContent).toContain("My friends · 4");
  expect(view.querySelector(".friends-add")?.textContent).not.toContain("Sami");
});

it("creates a private challenge from Discover and lists it under Upcoming", async () => {
  const view = await mount();
  await openSection(view, "Discover");
  await act(async () => button(view, "Create").click());
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("missing create sheet");
  await act(async () => button(sheet, "Create challenge").click());
  expect(sheet.querySelector('[role="alert"]')?.textContent).toContain("at least 3 characters");
  const [name, goal] = [...sheet.querySelectorAll("input")];
  if (!(name instanceof HTMLInputElement) || !(goal instanceof HTMLInputElement)) throw new Error("missing fields");
  await act(async () => setField(name, "Marche du midi"));
  await act(async () => setField(goal, "20 minutes de marche"));
  await act(async () => button(sheet, "14 days").click());
  await act(async () => button(sheet, "Inès").click());
  await act(async () => button(sheet, "Create challenge").click());
  expect(view.querySelector('[role="dialog"]')).toBeNull();
  expect(view.querySelector('.ui-segmented-control--chips [aria-selected="true"]')?.textContent).toBe("Upcoming 1");
  const card = view.querySelector(".ui-challenge-card")?.textContent ?? "";
  expect(card).toContain("Marche du midi");
  expect(card).toContain("created by you");
  expect(card).toContain("Personal challenge · private");
  expect(card).not.toContain("Berries");
  await openSection(view, "Discover");
  expect(view.textContent).not.toContain("Marche du midi");
});

function setField(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it.each([
  {
    locale: "en", mine: "My challenges", ongoing: "Ongoing", upcoming: "Upcoming", history: "History",
    empty: "No ongoing challenge for now.", find: "Find a challenge", discover: "Discover", partners: "From our partners",
    start: "Starts Monday 30 Nov", progress: "D1", days: "7 days", partner: "by Alan", avatars: "Me, Léa",
    multiplier: "×1.5 as a team", reward: "150 Berries to win", leave: "Leave",
    completed: [
      "Completed 9 November · 14 days · team of 4",
      "Completed 26 October · 5 days · solo",
      "Completed 12 October · 7 days · with Léa",
    ],
  },
  {
    locale: "fr", mine: "Mes défis", ongoing: "En cours", upcoming: "À venir", history: "Historique",
    empty: "Aucun défi en cours pour le moment.", find: "Trouver un défi", discover: "Découvrir", partners: "Les défis de nos partenaires",
    start: "Commence le lundi 30 nov.", progress: "J1", days: "7 jours", partner: "par Alan", avatars: "Moi, Léa",
    multiplier: "×1,5 en équipe", reward: "150 Berries à gagner", leave: "Quitter",
    completed: [
      "Terminé le 9 novembre · 14 jours · équipe de 4",
      "Terminé le 26 octobre · 5 jours · en solo",
      "Terminé le 12 octobre · 7 jours · avec Léa",
    ],
  },
] as const)("localizes the My challenges view in $locale", async (copy) => {
  const view = await mount(copy.locale);
  const chips = view.querySelector(".ui-segmented-control--chips");
  expect(chips?.getAttribute("aria-label")).toBe(copy.mine);
  expect(Array.from(chips?.querySelectorAll('[role="tab"]') ?? [], (tab) => tab.textContent))
    .toEqual([`${copy.ongoing} 0`, `${copy.upcoming} 0`, `${copy.history} 3`]);
  expect(view.querySelector(".ui-empty-state h2")?.textContent).toBe(copy.empty);
  await act(async () => button(view, copy.find).click());
  expect(view.querySelector('.challenges-bar [aria-selected="true"]')?.textContent).toBe(copy.discover);
  expect(view.querySelector(".ui-partner-challenges h2")?.textContent).toBe(copy.partners);

  await act(async () => updateCommunity((state) => joinChallenge(state, "sleep-7x7", ["Léa"])));
  await openSection(view, copy.mine);
  await openSection(view, copy.upcoming);
  const card = view.querySelector(".ui-challenge-card");
  expect(card?.textContent).toContain("Sleep 7 × 7");
  expect(card?.textContent).toContain("7 nights over 7 h");
  for (const text of [copy.start, copy.partner, copy.multiplier, copy.reward]) {
    expect(card?.textContent).toContain(text);
  }
  expect(card?.querySelector<HTMLButtonElement>("button")?.textContent).toBe(copy.leave);
  expect(card?.querySelector("ol")?.getAttribute("aria-label")).toBe(copy.days);
  expect(card?.querySelector("ol li")?.textContent).toBe(copy.progress);
  expect(card?.querySelector(".community-avatars")?.getAttribute("aria-label")).toBe(copy.avatars);

  await openSection(view, copy.history);
  expect(Array.from(view.querySelectorAll(".ui-challenge-history__copy .ui-text--caption"), (detail) => detail.textContent))
    .toEqual(copy.completed);
});

it("leaves an upcoming challenge and takes the empty-state action to Discover", async () => {
  updateCommunity((state) => joinChallenge(state, "sleep-7x7", []));
  const view = await mount();
  await openSection(view, "Upcoming");
  await act(async () => button(view, "Leave").click());
  expect(view.querySelector(".ui-challenge-card")).toBeNull();
  expect(view.querySelector(".ui-empty-state h2")?.textContent).toBe("No upcoming challenge.");
  await act(async () => button(view, "Find a challenge").click());
  expect(view.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Discover");
  expect(view.querySelectorAll(".ui-partner-challenges li button")).toHaveLength(4);
});

it.each([
  {
    locale: "en", discover: "Discover", create: "Create", team: "Find me a team", join: "Join",
    createTitle: "Your own challenge", createHint: "Pick the goal, the length and who you invite.",
    teamTitle: "No team?", teamHint: "Steve finds people near you doing the same challenge.",
    partners: "From our partners", firstDetail: "Alan · 7 days · Starts Monday 30 Nov",
    secondDetail: "Move Gym · 14 days · Already started", firstMeta: "23 teams · Léa is in",
    oneDay: " · 1 day · ", oneTeam: "60 · 1 team",
    empty: "You’ve joined every challenge running right now.", reset: "Reset the demo",
  },
  {
    locale: "fr", discover: "Découvrir", create: "Créer", team: "Trouve-moi une équipe", join: "Rejoindre",
    createTitle: "Ton propre défi", createHint: "Choisis l’objectif, la durée et les personnes à inviter.",
    teamTitle: "Pas d’équipe ?", teamHint: "Steve trouve des personnes près de chez toi qui font le même défi.",
    partners: "Les défis de nos partenaires", firstDetail: "Alan · 7 jours · Commence le lundi 30 nov.",
    secondDetail: "Move Gym · 14 jours · Déjà commencé", firstMeta: "23 équipes · Léa participe",
    oneDay: " · 1 jour · ", oneTeam: "60 · 1 équipe",
    empty: "Tu as rejoint tous les défis proposés pour le moment.", reset: "Réinitialiser la démo",
  },
] as const)("localizes Discover and the demo reset in $locale", async (copy) => {
  setPlan("free");
  const view = await mount(copy.locale);
  await openSection(view, copy.discover);
  const create = view.querySelector(".ui-challenge-create");
  const team = view.querySelector(".ui-challenge-team");
  const partnerList = () => view.querySelector(".ui-partner-challenges");
  const rows = partnerList()?.querySelectorAll("li");
  expect(create?.querySelector("h2")?.textContent).toBe(copy.createTitle);
  expect(create?.textContent).toContain(copy.createHint);
  expect(create?.querySelector("button")?.textContent).toBe(copy.create);
  expect(team?.querySelector("h2")?.textContent).toBe(copy.teamTitle);
  expect(team?.textContent).toContain(copy.teamHint);
  expect(partnerList()?.querySelector("h2")?.textContent).toBe(copy.partners);
  expect(rows).toHaveLength(4);
  expect(rows?.[0]?.textContent).toContain(copy.firstDetail);
  expect(rows?.[0]?.textContent).toContain(copy.firstMeta);
  expect(rows?.[0]?.querySelector("[data-locked]")?.textContent).toBe("100");
  rows?.forEach((row, index) => {
    const join = within(view).getByRole("button", { name: `${copy.join} ${demoChallenges[index]?.title}` });
    expect(row.contains(join)).toBe(true);
    expect(join.textContent).toBe(copy.join);
  });
  expect(rows?.[1]?.textContent).toContain(copy.secondDetail);
  expect(rows?.[2]?.textContent).toContain(copy.oneDay);
  expect(rows?.[2]?.querySelector(".ui-text--caption:last-child")?.textContent).toBe(copy.oneTeam);

  await act(async () => button(view, copy.team).click());
  const sheet = view.querySelector('[role="dialog"]');
  if (!(sheet instanceof HTMLElement)) throw new Error("Missing team join sheet");
  expect(sheet.textContent).toContain("Sleep 7 × 7");
  await act(async () => button(sheet, "Find me a team").click());
  expect(sheet.textContent).toContain("I found Inès and Marc");
  await act(async () => button(sheet, "See my challenges").click());
  await openSection(view, copy.discover);
  expect(partnerList()?.querySelectorAll("li")).toHaveLength(3);

  await act(async () => updateCommunity((state) => demoChallenges.reduce(
    (current, challenge) => joinChallenge(current, challenge.id, []), state,
  )));
  expect(partnerList()).toBeNull();
  expect(view.querySelector(".ui-partner-challenges__empty")?.textContent).toBe(copy.empty);
  expect(view.querySelector(".ui-challenge-team button")).toBeNull();
  const reset = button(view, copy.reset);
  expect(reset.textContent).toBe(copy.reset);
  await act(async () => reset.click());
  expect(partnerList()?.querySelectorAll("li")).toHaveLength(4);
});

it("keeps history and wallet Berries locked on the free plan", async () => {
  setPlan("free");
  const view = await mount();
  await openSection(view, "History");
  expect(view.querySelector(".ui-challenge-history [data-locked]")?.textContent).toBe("+150");
  const wallet = view.querySelector<HTMLButtonElement>(".ui-berries-button");
  expect(wallet?.hasAttribute("data-locked")).toBe(true);
  await act(async () => wallet?.click());
  expect(view.querySelector(".ui-rewards-wallet[data-locked]")?.textContent).toContain("Berries locked");
});

it.each([
  {
    locale: "en", mine: "My challenges", title: "Rewards", berriesLabel: "Rewards · 120 Berries", balance: "Your balance",
    next: "Only 30 Berries to go for “1 free session”.", allReady: "You can unlock everything. Well done!",
    nextFrom90: "Only 10 Berries to go for “Donation to a health charity”.",
    alanApp: "in the Alan app", ready: "Ready", premium: "With Alan", pill: "Berries",
    membersOnly: "For Alan members", locked: "Berries locked",
    lockedLabel: "Berries, for Alan members: open Rewards",
    lockedHint: "With Alan, every challenge earns you Berries to spend with our partners.",
    memberLink: ["120 Berries to spend", "Your rewards are waiting in the Alan app", "Open"],
    freeLink: ["Unlock your Berries", "Join Alan to earn and spend them", "Download"],
  },
  {
    locale: "fr", mine: "Mes défis", title: "Récompenses", berriesLabel: "Récompenses · 120 Berries", balance: "Ton solde",
    next: "Il te manque 30 Berries pour « 1 free session ».", allReady: "Tu peux tout débloquer. Bravo !",
    nextFrom90: "Il te manque 10 Berries pour « Donation to a health charity ».",
    alanApp: "dans l’application Alan", ready: "Disponible", premium: "Avec Alan", pill: "Mes Berries",
    membersOnly: "Pour les membres Alan", locked: "Berries verrouillées",
    lockedLabel: "Mes Berries, pour les membres Alan : ouvrir les récompenses",
    lockedHint: "Avec Alan, chaque défi te rapporte des Berries à dépenser chez nos partenaires.",
    memberLink: ["120 Berries à dépenser", "Tes récompenses t’attendent dans l’application Alan", "Ouvrir"],
    freeLink: ["Débloque tes Berries", "Rejoins Alan pour en gagner et les dépenser", "Télécharger"],
  },
] as const)("localizes Rewards and the Alan app bar in $locale", async (copy) => {
  updateCommunity((state) => ({ ...state, berries: 120 }));
  const view = await mount(copy.locale);
  const berries = button(view, "120");
  const wallet = () => view.querySelector(".ui-rewards-wallet");
  const rewards = () => view.querySelector(".ui-rewards-list");
  function expectLink(strings: readonly string[]) {
    const links = view.querySelectorAll("a.ui-alan-app-link");
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link?.getAttribute("href")).toBe(alanAppStoreUrl);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(Array.from(link?.querySelectorAll("strong, .ui-text, .ui-alan-app-link__cta") ?? [], (part) => part.textContent))
      .toEqual(strings);
  }

  expectLink(copy.memberLink);
  expect(berries.getAttribute("aria-label")).toBe(copy.berriesLabel);
  expect(berries.getAttribute("aria-pressed")).toBe("false");
  await act(async () => berries.click());
  expect(berries.getAttribute("aria-pressed")).toBe("true");
  expect(wallet()?.querySelector("h2")?.textContent).toBe("120");
  expect(wallet()?.textContent).toContain(copy.balance);
  expect(wallet()?.textContent).toContain(copy.next);
  expect(rewards()?.querySelector("h2")?.textContent).toBe(copy.title);
  expect(rewards()?.textContent).toContain(copy.alanApp);
  expect(rewards()?.textContent).toContain("Move Gym");
  expect(rewards()?.textContent).toContain(copy.ready);
  expect(rewards()?.querySelectorAll("progress")).toHaveLength(4);
  expect(rewards()?.querySelector("li:last-child strong")?.textContent).toBe("Donation to a health charity");
  expectLink(copy.memberLink);

  await act(async () => updateCommunity((state) => ({ ...state, berries: 90 })));
  expect(wallet()?.textContent).toContain(copy.nextFrom90);
  await act(async () => updateCommunity((state) => ({ ...state, berries: 400 })));
  expect(wallet()?.textContent).toContain(copy.allReady);
  await act(async () => setPlan("free"));
  expect(wallet()?.hasAttribute("data-locked")).toBe(true);
  expect(wallet()?.querySelector("h2")?.textContent).toBe(copy.locked);
  expect(wallet()?.textContent).toContain(copy.membersOnly);
  expect(wallet()?.textContent).toContain(copy.lockedHint);
  expect(rewards()?.hasAttribute("data-locked")).toBe(true);
  expect(rewards()?.querySelector("progress")).toBeNull();
  expect(rewards()?.textContent).toContain(copy.premium);
  expect(rewards()?.textContent).not.toContain(copy.ready);
  expect(berries.getAttribute("aria-label")).toBe(copy.lockedLabel);
  expect(berries.textContent).toBe(copy.pill);
  expectLink(copy.freeLink);

  await openSection(view, copy.mine);
  expect(rewards()).toBeNull();
  expect(berries.getAttribute("aria-pressed")).toBe("false");
  expectLink(copy.freeLink);
});
