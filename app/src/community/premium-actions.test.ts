// @vitest-environment happy-dom

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReminderControls } from "../app/reminders/reminder-controls.js";
import { LocaleProvider } from "../i18n/index.js";
import { demoPractitioners } from "../chat/demo-practitioners.js";
import { bookSelectedPractitioner } from "../server/booking/book-practitioner.js";
import { createDemoClock, demoStartIso } from "../server/demo/demo-clock.js";
import { createDemoRuntime } from "../server/demo/demo-runtime.js";
import { setPlan, type PremiumFeature } from "./plan.js";
import { planFromCookieHeader } from "./plan-cookie.js";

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
    // The plan reaches the server through the cookie setPlan wrote.
    run: async () => {
      const dataDir = mkdtempSync(join(tmpdir(), "steve-premium-test-"));
      const demo = createDemoRuntime({ dataDir, clock: createDemoClock({ start: new Date(demoStartIso) }) });
      try {
        const rpps = demoPractitioners[0]?.rpps;
        const result = await bookSelectedPractitioner(
          { practitioner: rpps },
          { demo, plan: planFromCookieHeader(document.cookie), directory: { apiKey: undefined } },
        );
        return result.kind === "confirmed";
      } finally {
        await demo.close();
        rmSync(dataDir, { recursive: true, force: true });
      }
    },
  },
  {
    feature: "phone-reminders",
    run: async () => {
      const container = await mount(
        createElement(
          LocaleProvider,
          {
            locale: "en",
            children: createElement(ReminderControls, {
            appointmentId: "demo-apt-1",
            practitionerName: "Dr Synthetic Alpha",
            startsAt: "2026-12-08T10:00:00+01:00",
            remindAt: "2026-12-08T09:00:00+01:00",
            now: "2026-12-06T10:00:00Z",
            }),
          },
        ),
      );
      await act(async () => {
        buttonWithText(container, "Change the reminder").click();
      });
      await act(async () => {
        buttonWithText(container, "By phone").click();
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

describe("plan cookie follows the client default", () => {
  it("a stale free cookie is replaced by alan when no plan is saved", async () => {
    document.cookie = "steve.plan=free; path=/";
    expect(planFromCookieHeader(document.cookie)).toBe("free");
    window.localStorage.clear();
    vi.resetModules();
    const fresh = await import("./plan.js");
    expect(fresh.getPlan()).toBe("alan");
    expect(planFromCookieHeader(document.cookie)).toBe("alan");
  });
});
