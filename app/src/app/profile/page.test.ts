// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import ProfilePage from "./page.js";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});

async function mount(): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(ProfilePage));
  });
  return container;
}

function buttonWithText(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes(text),
  );
  if (!(found instanceof HTMLButtonElement)) {
    throw new Error(`Missing button: ${text}`);
  }
  return found;
}

it("renders the patient identity, mascot, and profile menu sections", async () => {
  const container = await mount();
  expect(container.querySelector("h1")?.textContent).toBe("My profile");
  expect(container.querySelector(".steve-hero-mascot")?.getAttribute("src")).toBe(
    "/mascot/profile-card.webp",
  );
  expect(container.querySelector(".profile-avatar")?.textContent).toBe("PP");
  expect(container.querySelector(".profile-name")?.textContent).toBe("Peter Parker");
  expect(container.textContent).not.toContain("Données de démonstration");
  expect(container.textContent).toContain("Preferences");
  expect(container.textContent).toContain("Declared history");
  expect(container.textContent).not.toContain("Historique des appels");
  const menu = container.querySelector('[aria-label="Profile sections"]');
  expect([...(menu?.querySelectorAll("li") ?? [])].map((row) => row.textContent)).toEqual([
    "Preferences",
    "Declared history",
  ]);
});

it("displays preferences and declared history from @steve/profile", async () => {
  const container = await mount();
  await act(async () => {
    buttonWithText(container, "Preferences").click();
  });
  expect(container.textContent).toContain("Créneaux après 18 h en semaine");

  await act(async () => {
    buttonWithText(container, "Declared history").click();
  });
  expect(container.textContent).toContain("Céleste Vandroux");
  expect(container.textContent).toContain("without medical interpretation");
});

it("adds a preference via the in-memory profile store and rejects duplicates", async () => {
  const container = await mount();
  await act(async () => {
    buttonWithText(container, "Edit my profile").click();
  });
  const input = container.querySelector("#profile-new-preference");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("Missing preference input");
  }
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "Secteur 1 uniquement",
    );
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await act(async () => {
    buttonWithText(container, "Save preference").click();
  });
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Preference added.");

  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "Secteur 1 uniquement",
    );
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  await act(async () => {
    buttonWithText(container, "Save preference").click();
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "This preference is already saved.",
  );
});

it("removes a deleted preference from the memory card", async () => {
  const container = await mount();
  const card = container.querySelector(".home-memory");
  const preference = "Créneaux après 18 h en semaine";
  expect(card?.textContent).toContain(preference);

  await act(async () => {
    buttonWithText(container, "Preferences").click();
  });
  const preferenceRow = [...container.querySelectorAll(".profile-entry-row")].find((row) =>
    row.textContent?.includes(preference),
  );
  if (preferenceRow === undefined) {
    throw new Error(`Missing preference: ${preference}`);
  }
  await act(async () => {
    buttonWithText(preferenceRow, "Remove").click();
  });

  expect(container.querySelector('[role="status"]')?.textContent).toBe("Preference removed.");
  expect(card?.textContent).not.toContain(preference);
});
