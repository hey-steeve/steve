// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AlanAppLink } from "./alan-app-link";
import { ProfileMembership } from "./profile-membership";
import { ProfilePlanSwitch } from "./profile-plan-switch";

afterEach(cleanup);

it("labels the plan radios, renders the option slot and forwards the selected ID", () => {
  const onSelect = vi.fn();
  render(
    <ProfilePlanSwitch label="Choose a plan" plan="basic" onSelect={onSelect} options={[
      { id: "basic", label: "Basic" },
      { id: "plus", label: "Plus", logo: <img alt="" src="/plus.webp" /> },
    ]} />,
  );
  const group = within(screen.getByRole("radiogroup", { name: "Choose a plan" }));
  expect(group.getByRole("radio", { name: "Basic", checked: true })).toBeDefined();
  const plus = group.getByRole("radio", { name: "Plus", checked: false });
  expect(plus.querySelector("img")?.getAttribute("src")).toBe("/plus.webp");
  fireEvent.click(plus);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("plus");
});

it.each([true, false])("renders the supplied features and marks with member=%s", (member) => {
  const features = [
    { id: "preferences", title: "Preferences", detail: "Remember what you prefer" },
    { id: "rewards", title: "Rewards", detail: "Earn points" },
  ];
  render(
    <ProfileMembership member={member} title="Your plan" detail="Membership benefits"
      logo={<img alt="" src="/plan.webp" />} features={features} />,
  );
  const section = screen.getByRole("region", { name: "Your plan" });
  const card = within(section);
  expect(card.getByRole("heading", { name: "Your plan", level: 2 })).toBeDefined();
  expect(card.getByText("Membership benefits")).toBeDefined();
  expect(section.querySelector("img")?.getAttribute("src")).toBe("/plan.webp");
  const rows = card.getAllByRole("listitem");
  expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(features.map(({ title }) => title));
  expect(rows.map((row) => row.querySelector(".ui-text")?.textContent)).toEqual(features.map(({ detail }) => detail));
  for (const row of rows) {
    expect(row.hasAttribute("data-locked")).toBe(!member);
    const mark = row.querySelector('[aria-hidden="true"]');
    expect(mark?.textContent).toBe(member ? "✓" : "");
    expect(mark?.querySelector("svg") !== null).toBe(!member);
  }
});

it("puts the supplied logo and copy in a link with the supplied destination attributes", () => {
  render(
    <AlanAppLink href="/rewards" target="_blank" rel="noreferrer"
      logo={<img alt="" src="/rewards.webp" />} title="Your rewards" detail="See your points" cta="View" />,
  );
  const link = screen.getByRole("link", { name: "Your rewards See your points View" });
  expect(link.getAttribute("href")).toBe("/rewards");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noreferrer");
  expect(link.querySelector("img")?.getAttribute("src")).toBe("/rewards.webp");
});
