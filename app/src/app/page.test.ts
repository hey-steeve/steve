// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { baseSearchEntries } from "../search/search";
import Page from "./page.js";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(cleanup);

it("renders Home with Accueil active and a link to the conversation", () => {
  render(Page());
  const home = within(screen.getByRole("main"));
  expect(home.getByRole("heading", { level: 1, name: /^Hello Peter/ })).toBeDefined();
  const nav = within(home.getByRole("navigation", { name: "Navigation principale" }));
  const active = nav.getByRole("link", { name: "Accueil", current: "page" });
  expect(active.getAttribute("href")).toBe("/");
  expect(nav.getByRole("link", { name: "Steve" }).getAttribute("href")).toBe("/chat?from=home");
  expect(home.queryByRole("textbox")).toBeNull();
});

it("opens the sleep discussion through the chat route", () => {
  render(Page());
  fireEvent.click(screen.getByRole("button", { name: "Let’s talk" }));
  expect(router.push).toHaveBeenCalledExactlyOnceWith("/chat?from=home&discuss=sleep");
  expect(screen.queryByRole("textbox", { name: "Message for Steve" })).toBeNull();
});

it("links the Home search result to the root page", () => {
  expect(baseSearchEntries().find(({ title }) => title === "Home")?.href).toBe("/");
});
