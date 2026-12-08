// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { alanAppStoreUrl, setPlan } from "../../community/plan";
import { resetCommunity, updateCommunity } from "../../community/store";
import { createTranslator, LOCALE_COOKIE, LocaleProvider, localeCookie, resolveLocale } from "../../i18n";
import { getLocale } from "../../i18n/server";
import { agentStyleStorageKey } from "../../profile/agent-style";
import ProfilePage from "./page.js";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../../i18n/server", () => {
  function getRequestLocale() {
    const prefix = `${LOCALE_COOKIE}=`;
    const cookie = document.cookie.split("; ").find((entry) => entry.startsWith(prefix));
    return resolveLocale(cookie?.slice(prefix.length));
  }
  return {
    getLocale: async () => getRequestLocale(),
    getT: async () => createTranslator(getRequestLocale()),
  };
});
vi.mock("../../server/demo/profile", () => import("@steve/profile"));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.removeItem(agentStyleStorageKey);
  refresh.mockClear();
  document.cookie = `${LOCALE_COOKIE}=; Path=/; Max-Age=0`;
});

async function mount() {
  render(createElement(LocaleProvider, { locale: await getLocale(), children: await ProfilePage() }));
}

async function mountEnglish() {
  document.cookie = localeCookie("en");
  await mount();
}

it("renders identity, family and preferences on the detail page", async () => {
  await mountEnglish();
  expect(screen.getByRole("heading", { level: 1, name: "My profile" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Back" }).getAttribute("href")).toBe("/");
  const identity = within(screen.getByRole("region", { name: "Patient identity" }));
  expect(identity.getByText("PP").getAttribute("aria-hidden")).toBe("true");
  expect(identity.getByRole("heading", { level: 2, name: "Peter Parker" })).toBeDefined();
  expect(identity.getByText(/32 years old/)).toBeDefined();
  expect(identity.getByText("Demo")).toBeDefined();
  expect(screen.getByRole("region", { name: "Patient identity" }).querySelector("img")?.getAttribute("src")).toBe(
    "/mascot/profile-card.webp",
  );
  expect(screen.queryByText("Données de démonstration", { exact: false })).toBeNull();
  const family = within(screen.getByRole("region", { name: "Family" }));
  expect(family.getByText("Lina")).toBeDefined();
  expect(family.getByText("4 years old")).toBeDefined();
  expect(screen.getByRole("region", { name: "Preferences" })).toBeDefined();
  const editor = within(screen.getByRole("region", { name: "Profile sections" }));
  expect(editor.getByRole("button", { name: "Declared history" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Historique des appels")).toBeNull();
});

it("displays preferences and declared history from @steve/profile", async () => {
  await mountEnglish();
  const preferences = within(screen.getByRole("region", { name: "Preferences" }));
  expect(preferences.getByText(/Créneaux après 18 h en semaine/)).toBeDefined();

  const editor = within(screen.getByRole("region", { name: "Profile sections" }));
  fireEvent.click(editor.getByRole("button", { name: "Declared history" }));
  const declared = within(editor.getByRole("region", { name: "Declared history" }));
  expect(declared.getByText(/Céleste Vandroux/)).toBeDefined();
  expect(declared.getByText(/without medical interpretation/)).toBeDefined();
});

it("adds a preference via the in-memory profile store and rejects duplicates", async () => {
  await mountEnglish();
  const editor = within(screen.getByRole("region", { name: "Profile sections" }));
  fireEvent.click(editor.getByRole("button", { name: "Edit my profile" }));
  const edit = within(editor.getByRole("region", { name: "Edit my profile" }));
  const preference = "Secteur 1 uniquement";
  const input = edit.getByRole("textbox", { name: "Add a preference" });
  const save = edit.getByRole("button", { name: "Save preference" });
  fireEvent.input(input, { target: { value: preference } });
  fireEvent.click(save);
  expect(editor.getByRole("status").textContent).toBe("Preference added.");
  expect(within(screen.getByRole("list", { name: "Saved preferences" })).getByText(preference)).toBeDefined();

  fireEvent.input(input, { target: { value: preference } });
  fireEvent.click(save);
  expect(editor.getByRole("alert").textContent).toBe("This preference is already saved.");
  expect(within(screen.getByRole("list", { name: "Saved preferences" })).getAllByText(preference)).toHaveLength(1);
});

it("removes a deleted preference from the preferences and memory cards", async () => {
  await mountEnglish();
  const card = within(screen.getByRole("region", { name: "I remember you" }));
  const preferences = within(screen.getByRole("list", { name: "Saved preferences" }));
  const editor = within(screen.getByRole("region", { name: "Profile sections" }));
  const preference = "Créneaux après 18 h en semaine, ou le samedi matin.";
  expect(card.getByText(preference)).toBeDefined();

  fireEvent.click(preferences.getByRole("button", { name: `Remove ${preference}` }));

  expect(editor.getByRole("status").textContent).toBe("Preference removed.");
  expect(card.queryByText(preference)).toBeNull();
  expect(preferences.queryByText(preference)).toBeNull();
});

it("unlocks memory facts when the demo switches to Alan membership", async () => {
  await mountEnglish();
  const memory = within(screen.getByRole("region", { name: "I remember you" }));

  fireEvent.click(screen.getByRole("radio", { name: "No subscription" }));
  expect(memory.getAllByRole("listitem")).toHaveLength(3);
  expect(memory.getByText("3 more memories")).toBeDefined();

  fireEvent.click(screen.getByRole("radio", { name: "Alan member" }));
  expect(memory.getAllByRole("listitem")).toHaveLength(5);
  expect(memory.queryByText("3 more memories")).toBeNull();
});

it("shows challenges and invites for member and free profiles", async ({ onTestFinished }) => {
  onTestFinished(() => {
    setPlan("alan");
    resetCommunity();
  });
  setPlan("alan");
  updateCommunity((state) => ({ ...state, berries: 321 }));
  await mountEnglish();

  const challenges = within(screen.getByRole("region", { name: "My challenges" }));
  function expectCommunity(label: string, value: string, locked: boolean) {
    const balance = challenges.getByText(label).closest("li");
    expect(balance?.querySelector("strong")?.textContent).toBe(value);
    expect(balance?.hasAttribute("data-locked")).toBe(locked);
    expect(challenges.getByText("+150").hasAttribute("data-locked")).toBe(locked);
    const invite = within(screen.getByRole("region", { name: "Invite someone close" }));
    expect(invite.getByText("STEVE-7X7")).toBeDefined();
    expect(invite.getByRole("button", { name: "Share" })).toBeDefined();
  }

  expectCommunity("Berries", "321", false);
  fireEvent.click(screen.getByRole("radio", { name: "No subscription" }));
  expectCommunity("Berries with Alan", "—", true);
});

it("switches the membership card and Alan app link with the demo plan", async ({ onTestFinished }) => {
  onTestFinished(() => {
    setPlan("alan");
    resetCommunity();
  });
  setPlan("alan");
  updateCommunity((state) => ({ ...state, berries: 321 }));
  await mountEnglish();
  const radios = within(screen.getByRole("radiogroup", { name: "Demo profile" }));
  const identity = within(screen.getByRole("region", { name: "Patient identity" }));
  const featureTitles = ["Long memory", "Steve calls the practice", "Reminder calls", "Berries and rewards"];

  fireEvent.click(radios.getByRole("radio", { name: "No subscription", checked: false }));
  expect(radios.getByRole("radio", { name: "No subscription", checked: true })).toBeDefined();
  expect(identity.getByText(/· Free account$/)).toBeDefined();
  const free = within(screen.getByRole("region", { name: "Upgrade to Steve + Alan" }));
  expect(free.getByText("These features unlock with Alan.")).toBeDefined();
  const locked = free.getAllByRole("listitem");
  expect(locked.map((row) => row.querySelector("strong")?.textContent)).toEqual(featureTitles);
  expect(locked.map((row) => row.hasAttribute("data-locked"))).toEqual([true, true, true, true]);
  expect(screen.getByRole("link", {
    name: "Unlock your Berries Join Alan to earn and spend them Download",
  }).getAttribute("href")).toBe(alanAppStoreUrl);

  fireEvent.click(radios.getByRole("radio", { name: "Alan member", checked: false }));
  expect(radios.getByRole("radio", { name: "Alan member", checked: true })).toBeDefined();
  expect(identity.getByText(/· Alan member$/)).toBeDefined();
  const member = within(screen.getByRole("region", { name: "All of Steve, with Alan" }));
  expect(member.getByText("Included in your Alan health insurance.")).toBeDefined();
  const unlocked = member.getAllByRole("listitem");
  expect(unlocked.map((row) => row.querySelector("strong")?.textContent)).toEqual(featureTitles);
  expect(unlocked.map((row) => row.hasAttribute("data-locked"))).toEqual([false, false, false, false]);
  const appLink = screen.getByRole("link", { name: "321 Berries to spend Your rewards are waiting in the Alan app Open" });
  expect(appLink.getAttribute("href")).toBe(alanAppStoreUrl);
  expect(appLink.getAttribute("target")).toBe("_blank");
  expect(appLink.getAttribute("rel")).toBe("noreferrer");
});

it("unlocks the saved schedule when the demo switches to Alan membership", async () => {
  window.localStorage.setItem(agentStyleStorageKey, '{"address":"tu","tone":"doux","calls":"samedi"}');
  await mountEnglish();
  const card = within(screen.getByRole("region", { name: "Your Steve" }));

  fireEvent.click(screen.getByRole("radio", { name: "No subscription" }));
  const locked = card.getByRole("group", { name: "When I phone you With Alan" });
  expect(locked).toHaveProperty("disabled", true);
  const lockedSaturday = within(locked).getByRole("button", { name: "Saturday morning", pressed: false });
  expect(lockedSaturday).toHaveProperty("disabled", true);
  fireEvent.click(within(locked).getByRole("button", { name: "Never" }));
  expect(JSON.parse(window.localStorage.getItem(agentStyleStorageKey) ?? "null")).toMatchObject({ calls: "samedi" });

  fireEvent.click(screen.getByRole("radio", { name: "Alan member" }));
  const enabled = card.getByRole("group", { name: "When I phone you" });
  expect(enabled).toHaveProperty("disabled", false);
  expect(within(enabled).getByRole("button", { name: "Saturday morning", pressed: true })).toHaveProperty("disabled", false);
  fireEvent.click(within(enabled).getByRole("button", { name: "Never", pressed: false }));
  expect(within(enabled).getByRole("button", { name: "Never", pressed: true })).toBeDefined();
  expect(JSON.parse(window.localStorage.getItem(agentStyleStorageKey) ?? "null")).toMatchObject({ calls: "jamais" });
});

it("restores style choices and persists updated values with a refreshed preview", async () => {
  window.localStorage.setItem(agentStyleStorageKey, '{"address":"vous","tone":"direct","calls":"samedi"}');
  await mountEnglish();
  const card = within(screen.getByRole("region", { name: "Your Steve" }));
  expect(card.getByRole("button", { name: "Formal", pressed: true })).toBeDefined();
  expect(card.getByRole("button", { name: "Direct", pressed: true })).toBeDefined();
  expect(card.getByText(/I will remind you the day before/)).toBeDefined();

  fireEvent.click(card.getByRole("button", { name: "Playful", pressed: false }));
  expect(card.getByRole("button", { name: "Playful", pressed: true })).toBeDefined();
  expect(card.getByText(/Your calendar and I are counting on you/)).toBeDefined();
  expect(JSON.parse(window.localStorage.getItem(agentStyleStorageKey) ?? "null")).toEqual({
    address: "vous", tone: "drole", calls: "samedi",
  });
});

it("keeps the selected style in the current screen when storage is blocked", async () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  await mountEnglish();
  const card = within(screen.getByRole("region", { name: "Your Steve" }));
  expect(card.getByRole("button", { name: "Casual", pressed: true })).toBeDefined();
  fireEvent.click(card.getByRole("button", { name: "Formal", pressed: false }));
  expect(card.getByRole("button", { name: "Formal", pressed: true })).toBeDefined();
  expect(card.getByText(/Would that suit you/)).toBeDefined();

  cleanup();
  await mountEnglish();
  expect(screen.getByRole("button", { name: "Casual", pressed: true })).toBeDefined();
});

it("persists a selected locale, refreshes the route and rejects a tampered value", async () => {
  await mount();
  const language = screen.getByRole("combobox", { name: "Langue de l’interface" });
  const invalid = document.createElement("option");
  invalid.value = "pt";
  language.append(invalid);
  fireEvent.change(language, { target: { value: invalid.value } });
  expect(document.cookie).not.toContain(`${LOCALE_COOKIE}=`);
  expect(refresh).not.toHaveBeenCalled();

  fireEvent.change(language, { target: { value: "en" } });
  expect(document.cookie).toContain(`${LOCALE_COOKIE}=en`);
  expect(refresh).toHaveBeenCalledTimes(1);

  cleanup();
  await mount();
  expect(screen.getByRole("heading", { level: 1, name: "My profile" })).toBeDefined();
  expect(screen.getByRole("option", { name: "English", selected: true })).toBeDefined();

  fireEvent.change(screen.getByRole("combobox", { name: "Interface language" }), { target: { value: "fr" } });
  expect(document.cookie).toContain(`${LOCALE_COOKIE}=fr`);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it.each([
  ["fr", "Mon profil", "Langue de l’interface", "Français"],
  ["en", "My profile", "Interface language", "English"],
  ["pt", "Mon profil", "Langue de l’interface", "Français"],
])("applies the %s request cookie on the profile page", async (cookieValue, title, language, selected) => {
  document.cookie = `${LOCALE_COOKIE}=${cookieValue}; Path=/`;
  await mount();
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeDefined();
  expect(within(screen.getByRole("combobox", { name: language })).getByRole("option", { name: selected, selected: true })).toBeDefined();
});
