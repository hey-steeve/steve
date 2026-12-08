// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgentStyle } from "./agent-style";

afterEach(cleanup);

it("renders pressed options and invokes changes only for the enabled group", () => {
  const selectCasual = vi.fn();
  const selectFormal = vi.fn();
  const selectEvenings = vi.fn();
  render(
    <AgentStyle
      id="customize"
      title="Your Steve"
      previewLabel="Example"
      preview="See you Tuesday."
      groups={[
        {
          id: "address", label: "Address", selected: "tu",
          options: [
            { value: "tu", label: "Casual", onSelect: selectCasual },
            { value: "vous", label: "Formal", onSelect: selectFormal },
          ],
        },
        {
          id: "calls", label: "Reminders", selected: "soir", lockedTag: "With Alan",
          options: [{ value: "soir", label: "Evenings", onSelect: selectEvenings }],
        },
      ]}
    />,
  );

  const region = screen.getByRole("region", { name: "Your Steve" });
  const card = within(region);
  expect(region.id).toBe("customize");
  expect(card.getByRole("heading", { name: "Your Steve", level: 2 })).toBeDefined();
  expect(card.getByText("Example")).toBeDefined();
  expect(card.getByText("See you Tuesday.").tagName).toBe("Q");
  const unlocked = within(card.getByRole("group", { name: "Address" }));
  expect(unlocked.getByRole("button", { name: "Casual", pressed: true })).toBeDefined();
  fireEvent.click(unlocked.getByRole("button", { name: "Formal", pressed: false }));
  expect(selectFormal).toHaveBeenCalledTimes(1);
  expect(selectCasual).not.toHaveBeenCalled();

  const locked = card.getByRole("group", { name: "Reminders With Alan" });
  expect(locked).toBeInstanceOf(HTMLFieldSetElement);
  expect(locked).toHaveProperty("disabled", true);
  expect(locked.querySelector("legend .ui-tag")?.textContent).toBe("With Alan");
  const evenings = within(locked).getByRole("button", { name: "Evenings", pressed: false });
  expect(evenings).toHaveProperty("disabled", true);
  fireEvent.click(evenings);
  expect(selectEvenings).not.toHaveBeenCalled();
});
