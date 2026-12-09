import { expect, it } from "vitest";
import { appTabs, isTabRoute, returnHrefFor, steveHrefFor, tabIdFor } from "./tabs";

const tabs = [
  ["home", "/"],
  ["agenda", "/agenda"],
  ["documents", "/documents"],
  ["challenges", "/challenges"],
] as const;

it("defines the four tabs in navigation order", () => {
  expect(appTabs.map(({ id, href }) => [id, href])).toEqual(tabs);
  for (const path of ["/chat", "/health", "/inbox", "/profile"]) {
    expect(tabIdFor(path)).toBeUndefined();
    expect(isTabRoute(path)).toBe(false);
  }
});

it.each(tabs)("builds a chat link for %s and maps the tab route", (id, path) => {
  expect(tabIdFor(path)).toBe(id);
  expect(isTabRoute(path)).toBe(true);
  expect(steveHrefFor(id)).toBe(`/chat?from=${id}`);
});

it("links Health to the lab proposal and back", () => {
  expect(steveHrefFor("lab")).toBe("/chat?from=lab");
  expect(returnHrefFor("lab")).toBe("/health");
});

it.each([
  ...tabs,
  [undefined, "/"],
  [null, "/"],
  ["", "/"],
  ["unknown", "/"],
  ["constructor", "/"],
  ["/agenda", "/"],
  ["//evil.example", "/"],
  ["https://evil.example/", "/"],
  ["/" + "vault", "/"],
  ["%2F%2Fevil.example", "/"],
  [["agenda", "documents"], "/"],
] as const)("resolves chat origin %j to %s", (from, href) => {
  expect(returnHrefFor(from)).toBe(href);
});
