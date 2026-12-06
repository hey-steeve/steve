// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Transcript } from "./organisms";

afterEach(cleanup);

it("passes the caller's footer link through unchanged after the bubble", () => {
  render(<Transcript messages={[
    { id: "reply", role: "agent", text: "Message", footer: <a href="tel:15">Call 15</a> },
  ]} />);
  const row = within(screen.getByRole("listitem"));
  const link = row.getByRole("link", { name: "Call 15" });
  expect(link.getAttribute("href")).toBe("tel:15");
  expect(link.textContent).toBe("Call 15");
  expect(row.getByText("Message").nextElementSibling).toBe(link);
});
