// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SegmentedControl } from ".";

afterEach(cleanup);

const options = [
  { id: "mine", label: "My challenges" },
  { id: "discover", label: "Discover" },
] as const;

it("keeps all segments tabbable and uses native button activation", () => {
  function Control() {
    const [selected, setSelected] = useState<"mine" | "discover">("mine");
    return <SegmentedControl label="Challenges" options={options} selected={selected} onSelect={setSelected} />;
  }

  render(<Control />);
  const list = screen.getByRole("tablist", { name: "Challenges" });
  const mine = within(list).getByRole<HTMLButtonElement>("tab", { name: "My challenges", selected: true });
  const discover = within(list).getByRole<HTMLButtonElement>("tab", { name: "Discover", selected: false });
  expect([mine.tabIndex, discover.tabIndex]).toEqual([0, 0]);
  expect(discover.type).toBe("button");
  discover.focus();
  expect(document.activeElement).toBe(discover);
  expect(fireEvent.keyDown(discover, { key: "Enter" })).toBe(true);
  // Happy DOM does not synthesize the native keyboard click.
  fireEvent.click(discover, { detail: 0 });
  expect(discover.getAttribute("aria-selected")).toBe("true");
  expect(mine.getAttribute("aria-selected")).toBe("false");
  expect(list.style.getPropertyValue("--ui-segmented-control-index")).toBe("1");
});

it("supports an inactive tablist and sends the selected option id", () => {
  const select = vi.fn();
  render(<SegmentedControl label="Challenges" options={options} selected={null} onSelect={select} />);
  const list = screen.getByRole("tablist");
  expect(list.hasAttribute("data-inactive")).toBe(true);
  expect(within(list).queryByRole("tab", { selected: true })).toBeNull();
  expect(list.querySelector(".ui-segmented-control__thumb")?.getAttribute("aria-hidden")).toBe("true");
  fireEvent.click(within(list).getByRole("tab", { name: "Discover", selected: false }));
  expect(select).toHaveBeenCalledExactlyOnceWith("discover");
});

it("shows optional counts, including zero, only in the chip variant", () => {
  const choices = [
    { id: "ongoing", label: "Ongoing", count: 0 },
    { id: "upcoming", label: "Upcoming", count: 2 },
    { id: "history", label: "History" },
  ] as const;
  const select = vi.fn();
  const props = { label: "My challenges", options: choices, selected: "ongoing", onSelect: select } as const;
  const { rerender } = render(<SegmentedControl {...props} />);
  const list = screen.getByRole("tablist", { name: "My challenges" });
  expect(list.classList.contains("ui-segmented-control--segments")).toBe(true);
  expect(list.querySelector(".ui-segmented-control__count")).toBeNull();
  expect(within(list).getByRole("tab", { name: "Ongoing", selected: true })).toBeDefined();

  rerender(<SegmentedControl {...props} variant="chips" />);
  expect(list.classList.contains("ui-segmented-control--chips")).toBe(true);
  expect(list.querySelector(".ui-segmented-control__thumb")).toBeNull();
  expect(within(list).getByRole("tab", { name: "Ongoing 0", selected: true })).toBeDefined();
  expect(within(list).getByRole("tab", { name: "History" }).querySelector(".ui-segmented-control__count")).toBeNull();
  fireEvent.click(within(list).getByRole("tab", { name: "Upcoming 2", selected: false }));
  expect(select).toHaveBeenCalledExactlyOnceWith("upcoming");
});
