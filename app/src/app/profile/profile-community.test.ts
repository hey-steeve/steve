// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setPlan } from "../../community/plan";
import { joinChallenge, resetCommunity, updateCommunity } from "../../community/store";
import { LocaleProvider, type Locale } from "../../i18n";
import { importSpecifiers } from "../../route-boundary";
import { ProfileChallenges, ProfileInvite } from "./profile-community.js";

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
  vi.unstubAllGlobals();
});

async function mount(node: ReturnType<typeof createElement>, locale: Locale = "en"): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(LocaleProvider, { locale, children: node }));
  });
  return container;
}

it("imports no route styles for the community cards", () => {
  const moduleUrl = import.meta.url;
  const source = readFileSync(new URL("./profile-community.tsx", moduleUrl), "utf8");
  expect(importSpecifiers(source).filter((specifier) => specifier.endsWith(".css"))).toEqual([]);
});

it("shows challenge stats, the current challenge and past rewards", async () => {
  updateCommunity((state) => joinChallenge(state, "sleep-7x7", ["Léa"]));
  const view = await mount(createElement(ProfileChallenges));
  expect(view.querySelector("h2")?.textContent).toBe("My challenges");
  expect(view.textContent).toContain("200Berries");
  expect(view.textContent).toContain("Sleep 7 × 7 · with Léa");
  expect(view.textContent).toContain("+150");
});

it("offers a referral code that works outside Alan", async () => {
  const view = await mount(createElement(ProfileInvite));
  expect(view.textContent).toContain("Even if they’re not with Alan");
  expect(view.textContent).toContain("STEVE-7X7");
  expect(view.querySelector("button")?.textContent).toContain("Share");
});

it("localizes challenge labels and team descriptions while keeping the demo titles and names", async () => {
  updateCommunity((state) => joinChallenge(state, "sleep-7x7", ["Léa", "Inès"]));
  const view = await mount(createElement(ProfileChallenges), "fr");

  expect(view.querySelector("h2")?.textContent).toBe("Mes défis");
  expect(view.textContent).toContain("Sleep 7 × 7 · avec Léa et Inès");
  expect(view.textContent).toContain("10,000 steps · équipe de 4");
  expect(view.textContent).toContain("Screens off at 10 pm · en solo");
  expect(view.textContent).toContain("Hydration 1.5 L · avec Léa");
});

it.each(["native", "clipboard"])("records a successful %s share", async (method) => {
  const share = vi.fn().mockResolvedValue(undefined);
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { share: method === "native" ? share : undefined, clipboard: { writeText } });
  const view = await mount(createElement(ProfileInvite));

  await act(async () => { view.querySelector("button")?.click(); });

  const message = "I look after my health with Steve. Join me with code STEVE-7X7: we each get 50 Berries after your first challenge.";
  if (method === "native") {
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: "Steve", text: message });
    expect(writeText).not.toHaveBeenCalled();
  } else {
    expect(writeText).toHaveBeenCalledExactlyOnceWith(message);
  }
  expect(view.querySelector('[role="status"]')?.textContent).toBe("Invite ready to send.");
  expect(view.textContent).toContain("3 people invited · 1 already finished a challenge");
});

it("keeps the invited count when native sharing is cancelled", async () => {
  const share = vi.fn().mockRejectedValue(new DOMException("Cancelled", "AbortError"));
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { share, clipboard: { writeText } });
  const view = await mount(createElement(ProfileInvite));

  await act(async () => { view.querySelector("button")?.click(); });

  expect(writeText).not.toHaveBeenCalled();
  expect(view.querySelector('[role="status"]')?.textContent).toBe("Sharing cancelled.");
  expect(view.textContent).toContain("2 people invited · 1 already finished a challenge");
});
