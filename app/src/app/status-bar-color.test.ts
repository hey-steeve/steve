// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import path from "node:path";
import { designTokens } from "@steve/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { viewport } from "./chat/layout.js";
import ChatPage from "./chat/chat-page.js";
import { writingField } from "./chat/test-writing.js";
import { catalogs, createTranslator, LocaleProvider } from "../i18n";
import { HomeScreen } from "./home-screen.js";
import { homeFixture, homeStyles } from "./home-test-fixture.js";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const page = "#eff1fe";

const chatCss = readFileSync(
  path.join(process.cwd(), "app/src/app/chat/chat.css"),
  "utf8",
);

it("pins theme-color to the flat page background", () => {
  expect(designTokens.color.page).toBe(page);
  expect(viewport.themeColor).toBe(page);
});

it("paints the home screen and the chat screen with that flat page background", async () => {
  const style = document.createElement("style");
  style.textContent = `${homeStyles}\n${chatCss}`;
  document.head.append(style);
  document.documentElement.style.setProperty("--color-page", page);

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );

  const view = await mount();
  const home = view.container.querySelector(".ui-tab-screen");
  if (!(home instanceof HTMLElement)) throw new Error("missing home screen");
  const statusBar = view.container.querySelector(".ui-tab-screen__status-bar");
  if (!(statusBar instanceof HTMLElement)) throw new Error("missing status bar surface");
  expect(paint(statusBar)).toEqual({
    backgroundColor: channels(page),
    backgroundImage: "none",
  });
  expect(paint(home)).toEqual({
    backgroundColor: channels(page),
    backgroundImage: "none",
  });

  await act(async () => {
    view.root.render(createElement(ChatPage, { key: "conversation", mode: "conversation" }));
  });
  const field = writingField(view.container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  await act(async () => {
    setField(field, "Hello");
  });
  const send = view.container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
  if (!(send instanceof HTMLButtonElement)) throw new Error("missing send button");
  await act(async () => send.click());

  const chat = pageOf(view.container);
  expect(paint(chat)).toEqual({
    backgroundColor: channels(page),
    backgroundImage: "none",
  });
});

function pageOf(container: ParentNode): HTMLElement {
  const page = container.querySelector(".chat-page");
  if (!(page instanceof HTMLElement)) {
    throw new Error("missing chat page");
  }
  return page;
}

function setField(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(field, value);
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

function paint(page: HTMLElement): {
  backgroundColor: string;
  backgroundImage: string;
} {
  const style = getComputedStyle(page);
  return {
    backgroundColor: channels(style.backgroundColor),
    backgroundImage: image(style.backgroundImage),
  };
}

function image(value: string): string {
  if (value === "" || value === "none" || value === "initial") {
    return "none";
  }
  return value;
}

function channels(color: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex !== null) {
    const value = hex[1] ?? "";
    return rgb(
      Number.parseInt(value.slice(0, 2), 16),
      Number.parseInt(value.slice(2, 4), 16),
      Number.parseInt(value.slice(4, 6), 16),
    );
  }
  const match =
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
      color,
    );
  if (match === null) {
    return color;
  }
  return rgb(Number(match[1]), Number(match[2]), Number(match[3]));
}

function rgb(red: number, green: number, blue: number): string {
  return `rgb(${red}, ${green}, ${blue})`;
}

async function mount(): Promise<{ container: HTMLDivElement; root: Root }> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(LocaleProvider, {
      key: "home",
      locale: "fr",
      children: createElement(HomeScreen, { data: homeFixture, firstName: "Peter", locale: "fr", t: createTranslator("fr") }),
    }));
  });
  return { container, root };
}

const roots: Root[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.head.replaceChildren();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("style");
});
