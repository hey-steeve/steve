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
