// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { ok } from "node:assert/strict";
import { afterEach, expect, it } from "vitest";
import { LocaleProvider } from "../../i18n";
import { ProfileMemory } from "./profile-memory";

afterEach(cleanup);

it.each(["scripted", "live"] as const)("shows supplied facts, gating and %s provenance", (source) => {
  render(
    <LocaleProvider locale="en">
      <ProfileMemory title="My memory" description="What you shared" source={source}
        mascot={<img src="/mascot/thinking.webp" alt="" />}
        facts={[{ label: "Preference", text: "After work" }]}
        locked={{ label: "1 more memory", description: "See more with a membership.", tag: "With Alan" }} />
    </LocaleProvider>,
  );
  const card = within(screen.getByRole("region", { name: "My memory" }));
  expect(card.getByRole("heading", { name: "My memory", level: 2 })).toBeDefined();
  expect(card.getByText("What you shared")).toBeDefined();
  expect(card.queryByRole("img")).toBeNull();
  const rows = card.getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  const [fact, locked] = rows;
  ok(fact && locked);
  expect(within(fact).getByText("Preference")).toBeDefined();
  expect(within(fact).getByText("After work")).toBeDefined();
  expect(within(locked).getByText("1 more memory")).toBeDefined();
  expect(within(locked).getByText("With Alan")).toBeDefined();
  expect(within(locked).getByText("See more with a membership.")).toBeDefined();
  expect(card.queryAllByText("Demo")).toHaveLength(source === "scripted" ? 1 : 0);
});
