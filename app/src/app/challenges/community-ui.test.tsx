// @vitest-environment happy-dom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Avatars } from "./community-ui";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("renders two avatar badges without a duplicate-key warning when names match", () => {
  // eslint-disable-next-line steve/no-console -- React reports duplicate keys through console.error.
  const consoleError = vi.spyOn(console, "error");
  render(<Avatars names={["Me", "Me"]} />);
  expect(screen.getAllByText("M", { selector: ".community-avatar" })).toHaveLength(2);
  expect(consoleError).not.toHaveBeenCalled();
});
