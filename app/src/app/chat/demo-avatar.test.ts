// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { demoUserAvatarSrc } from "../../chat/demo-user-avatar.js";
import ChatPage from "./chat-page.js";
import { writingField } from "./test-writing.js";
import { catalogs, LocaleProvider } from "../../i18n";
import { HomeScreen } from "../home-screen.js";
import { homeTestProps } from "../home-test-fixture.js";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});

it("does not render the user's photo in the home header", async () => {
  expect(demoUserAvatarSrc).toBe("/demo/user-avatar.webp");
  const view = await mountHome();
  expect(view.container.querySelector(".chat-profile")).toBeNull();
  const photos = [...view.container.querySelectorAll(`.ui-hero-header img[src="${demoUserAvatarSrc}"]`)];
  expect(photos).toEqual([]);
  expect(view.container.querySelector(".ui-pill-nav__steve img")?.getAttribute("src")).toBe(
    "/mascot/pfp-lavender-profile.webp",
  );
});

it("shows the demo photo on the user message avatar", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );
  const view = await mount();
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
  const avatar = view.container.querySelector(".ui-transcript__row--user .ui-chat-avatar-user");
  const photo = avatar?.querySelector("img");
  if (!(avatar instanceof HTMLElement) || !(photo instanceof HTMLImageElement)) {
    throw new Error("missing user avatar photo");
  }
  expect(photo.getAttribute("src")).toBe(demoUserAvatarSrc);
  expect(photo.getAttribute("alt")).toBe("");
  expect(avatar.querySelector("svg")).toBeNull();
});

async function mount(): Promise<{ container: HTMLDivElement }> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(ChatPage, { mode: "conversation" }));
  });
  return { container };
}

async function mountHome(): Promise<{ container: HTMLDivElement }> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(LocaleProvider, { locale: "fr", children: createElement(HomeScreen, homeTestProps) }));
  });
  return { container };
}

const roots: Root[] = [];

function setField(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(field, value);
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}
