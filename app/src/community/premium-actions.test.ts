// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import BookingClient from "../app/booking/booking-client.js";
import RemindersClient from "../app/reminders/reminders-client.js";
import { FaceIdGate } from "../app/vault/face-id-gate.js";
import { setPlan, type PremiumFeature } from "./plan.js";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
  setPlan("alan");
  window.localStorage.clear();
});

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(node);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return container;
}

function buttonWithText(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes(text),
  );
  if (!(found instanceof HTMLButtonElement)) throw new Error(`Missing button: ${text}`);
  return found;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

// Each action returns true when the premium action ran.
const actions: readonly { feature: PremiumFeature; run: () => Promise<boolean> }[] = [
  {
    feature: "booking-call",
    run: async () => {
      const container = await mount(createElement(BookingClient, { callDelayMs: 0 }));
      await act(async () => {
        buttonWithText(container, "No free slot").click();
      });
      await act(async () => {
        buttonWithText(container, "Start the call to the practice").click();
      });
      await settle();
      return container.textContent?.includes("No slot confirmed") === true;
    },
  },
  {
    feature: "vault",
    run: async () => {
      const container = await mount(
        createElement(FaceIdGate, {
          timings: { scanMs: 0, successMs: 0 },
          children: () => createElement("p", null, "Vault content"),
        }),
      );
      // Mount auto-unlocks; the button is the manual path.
      const manual = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Unlock with Face ID"),
      );
      if (manual instanceof HTMLButtonElement) {
        await act(async () => {
          manual.click();
        });
        await settle();
      }
      return container.textContent?.includes("Vault content") === true;
    },
  },
  {
    feature: "phone-reminders",
    run: async () => {
      const container = await mount(createElement(RemindersClient));
      await act(async () => {
        buttonWithText(container, "Edit the reminder").click();
      });
      await act(async () => {
        buttonWithText(container, "By call").click();
      });
      await act(async () => {
        buttonWithText(container, "Save").click();
      });
      await settle();
      return container.querySelector('[role="status"]')?.textContent === "Reminder updated.";
    },
  },
];

describe("premium actions are gated at their destination", () => {
  for (const { feature, run } of actions) {
    it(`${feature}: free is refused`, async () => {
      setPlan("free");
      expect(await run()).toBe(false);
    });
    it(`${feature}: alan is allowed`, async () => {
      setPlan("alan");
      expect(await run()).toBe(true);
    });
  }
});
