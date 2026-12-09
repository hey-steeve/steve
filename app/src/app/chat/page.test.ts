// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import path from "node:path";
import { designTokens } from "@steve/shared";
import { within } from "@testing-library/react";
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chatRequestLimits } from "../../chat/request.js";
import { catalogs, createTranslator, LocaleProvider, type Locale } from "../../i18n";
import * as liveCall from "../../voice/live-call.js";
import { createBrowserCallDeps } from "../../voice/mock-call.js";
import type { RealtimeSocketOptions } from "../../voice/realtime-socket.js";
import { call15Now, call3114Now } from "../api/chat/emergency-templates.js";
import RootLayout from "../layout.js";
import ChatPage from "./chat-page.js";
import { sleepDiscussPrompt } from "./discuss-prompts.js";
import { acceptLabAppointment, proposeLabAppointment } from "./lab-proposal";
import { HomeScreen } from "../home-screen.js";
import { homeTestProps } from "../home-test-fixture.js";
import Page from "./page.js";
import { writingField } from "./test-writing.js";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "alan-sans" }),
}));
vi.mock("../../i18n/server", () => ({ getLocale: async () => "fr" }));
vi.mock("./lab-proposal", () => ({ proposeLabAppointment: vi.fn(), acceptLabAppointment: vi.fn() }));
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const organismsCss = readFileSync(
  path.join(process.cwd(), "app/src/ui/organisms/organisms.css"),
  "utf8",
);
const templatesCss = readFileSync(
  path.join(process.cwd(), "app/src/ui/templates/templates.css"),
  "utf8",
);

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

beforeEach(() => {
  router.replace.mockClear();
  vi.mocked(proposeLabAppointment).mockReset();
  vi.mocked(acceptLabAppointment).mockReset();
});

it("limits the composer to the user message cap", async () => {
  const view = await mount();
  expect(writingField(view.container)?.getAttribute("maxlength")).toBe(
    String(chatRequestLimits.maxMessageChars),
  );
});

it.each(["fr", "en"] as const)("shows the conversation header actions and message avatars in %s", async (locale) => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );
  const page = createElement(ChatPage, { mode: "conversation" });
  const view = await mount(createElement(LocaleProvider, { locale, children: page }));
  await openConversation(view, locale);

  const t = createTranslator(locale);
  const header = view.container.querySelector<HTMLElement>(".ui-template-header");
  const trailing = header?.querySelector<HTMLElement>(".ui-template-header__trailing");
  if (!header || !trailing) throw new Error("missing conversation header or trailing slot");
  expect(header.querySelector('[aria-label="Profil"]')).toBeNull();
  expect(within(header).getByRole("heading", { level: 1, name: "Steve" })).toBeDefined();
  expect(within(header).getByRole("link", { name: t("common.close") })).toBeDefined();
  expect(within(trailing).getByRole("button", { name: t("chat.callSteve") })).toBeDefined();
  expect(within(trailing).getByRole("button", { name: t("chat.endConversation") })).toBeDefined();
  expect(trailing.querySelector("p.ui-chat-badge")?.textContent).toBe(t("chat.demoReplies"));
  expect(
    view.container.querySelector(".ui-chat-avatar-agent img")?.getAttribute("src"),
  ).toBe("/mascot/pfp-lavender-profile.webp");
  expect(view.container.querySelector(".ui-chat-avatar-user")).not.toBeNull();
  expect(view.container.querySelector(".ui-chat-avatar-agent")).not.toBeNull();
});

it.each([{}, { ecrire: "1" }])("opens a focused conversation without Home or navigation for %j", async (query) => {
  const { container } = await mount(await Page({ searchParams: Promise.resolve(query) }));
  expect(container.querySelector(".chat-home-hero, .chat-greeting, .chat-header-home, .ui-hero-header, .ui-tab-screen")).toBeNull();
  expect(container.querySelector('nav, [role="navigation"], .app-nav, .app-tabbar, .ui-pill-nav')).toBeNull();
  expect(container.querySelector("h1")?.textContent).toBe("Steve");
  expect(container.querySelector("main .ui-detail-template > .ui-sheet > .chat-scroll")).not.toBeNull();
  expect(document.activeElement).toBe(composerField(container));
});

// tabs.test.ts covers the origin mapping. This exercises the href and close action on the route.
it.each([
  ["home", "/"],
  ["agenda", "/agenda"],
  ["documents", "/documents"],
  ["challenges", "/challenges"],
  [undefined, "/"],
  ["unknown", "/"],
  ["//evil", "/"],
  ["https://x", "/"],
  ["/" + "vault", "/"],
  [["agenda", "documents"], "/"],
])("closes a conversation with origin %j to %s", async (from, href) => {
  stubReducedMotion();
  const { container } = await mount(await Page({ searchParams: Promise.resolve(from === undefined ? {} : { from }) }));
  const close = closeLink(container);
  expect(close.getAttribute("href")).toBe(href);
  await act(async () => close.click());
  expect(router.replace).toHaveBeenCalledExactlyOnceWith(href);
});

it("submits the sleep discussion once and preserves the close destination", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ reply: "D'accord.", mocked: true, model: "mock" }));
  vi.stubGlobal("fetch", fetchMock);
  stubReducedMotion();
  const page = await Page({ searchParams: Promise.resolve({ from: "home", discuss: "sleep" }) });
  const { container } = await mount(createElement(StrictMode, null, page));
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/chat", expect.objectContaining({
    body: JSON.stringify({ messages: [{ role: "user", content: sleepDiscussPrompt }], locale: "fr" }),
  }));
  expect(container.querySelector(".ui-message-bubble--user")?.textContent).toBe(sleepDiscussPrompt);
  expect(container.querySelector(".ui-chat-agent-text")?.textContent).toBe("D'accord.");
  expect(window.location.search).toBe("?from=home");
  await act(async () => closeLink(container).click());
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("does not submit the sleep discussion after unmounting", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ reply: "D'accord.", mocked: true, model: "mock" }));
  vi.stubGlobal("fetch", fetchMock);
  stubReducedMotion();
  const page = await Page({ searchParams: Promise.resolve({ from: "home", discuss: "sleep" }) });
  const { root } = createMount();

  // Commit the mount effects before unmounting in the same turn.
  act(() => root.render(createElement(StrictMode, null, page)));
  act(() => root.unmount());

  await act(async () => {});
  expect(fetchMock).not.toHaveBeenCalled();
});

const labProposal = {
  kind: "proposal", proposalId: "proposal-returned-by-server",
  text: "A result is outside its reference range. Book a check-up?", source: "scripted",
} as const;

const confirmedLabAppointment = {
  kind: "confirmed", appointmentId: "booking-demo-test", source: "scripted", practitionerName: "Camille Lunéval",
  startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00",
} as const;

it.each([
  {
    locale: "fr", action: "Prendre rendez-vous", confirmed: "Rendez-vous confirmé",
    where: "Retrouvez-le dans votre agenda et vos rappels.",
    when: "jeudi 3 décembre · 10:00 – 10:30", who: "avec Camille Lunéval",
  },
  {
    locale: "en", action: "Book an appointment", confirmed: "Appointment confirmed",
    where: "Find it in your agenda and your reminders.",
    when: "Thursday 3 December · 10:00 – 10:30", who: "with Camille Lunéval",
  },
] as const)("books the lab proposal in $locale without an emergency number (BC-42)", async (copy) => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  stubReducedMotion();
  vi.mocked(proposeLabAppointment).mockResolvedValue(labProposal);
  vi.mocked(acceptLabAppointment).mockResolvedValue(confirmedLabAppointment);
  const page = await Page({ searchParams: Promise.resolve({ from: "lab" }) });
  const { container } = await mount(createElement(StrictMode, null, createElement(LocaleProvider, { locale: copy.locale, children: page })));
  const t = createTranslator(copy.locale);
  const thread = within(container).getByRole("list");
  expect(thread.querySelector("li")?.classList.contains("ui-transcript__row--agent")).toBe(true);
  expect(within(thread).getByRole("heading", { name: labProposal.text }).textContent).toBe(labProposal.text);
  expect(thread.querySelector("[data-demo-tag]")?.textContent).toBe(t("demo.tag"));
  expect(thread.textContent).not.toMatch(/\b(?:15|3114|112)\b/);
  expect(proposeLabAppointment).toHaveBeenCalledTimes(1);
  expect(closeLink(container).getAttribute("href")).toBe("/health");
  expect(copy.action).toBe(t("booking.title"));
  await act(async () => within(thread).getByRole("button", { name: copy.action }).click());

  expect(acceptLabAppointment).toHaveBeenCalledExactlyOnceWith(labProposal.proposalId);
  const slot = within(thread).getByRole("region", { name: copy.confirmed });
  expect(within(slot).getByText(copy.confirmed)).toBeDefined();
  expect(within(slot).getByText(copy.where)).toBeDefined();
  expect(within(slot).getByText(copy.when)).toBeDefined();
  expect(within(slot).getByText(copy.who)).toBeDefined();
  expect(slot.querySelector("[data-demo-tag]")?.textContent).toBe(t("demo.tag"));
  expect(within(slot).getByRole("link", { name: t("nav.agenda") }).getAttribute("href")).toBe("/agenda");
  expect(within(slot).getByRole("link", { name: t("reminders.title") }).getAttribute("href")).toBe("/reminders");
  expect(within(thread).queryByRole("button", { name: copy.action })).toBeNull();
  expect(thread.textContent).not.toMatch(/\b(?:15|3114|112)\b/);
  await act(async () => closeLink(container).click());
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/health");
});

it("keeps the confirmed lab slot after two clicks before pending is rendered", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  vi.mocked(proposeLabAppointment).mockResolvedValue(labProposal);
  const booking = deferred<typeof confirmedLabAppointment>();
  vi.mocked(acceptLabAppointment).mockReturnValueOnce(booking.promise).mockResolvedValueOnce({ kind: "error" });
  const { container } = await mount(await Page({ searchParams: Promise.resolve({ from: "lab" }) }));
  const chat = within(container);
  const button = chat.getByRole("button", { name: catalogs.fr["booking.title"] });

  await act(async () => {
    button.click();
    button.click();
  });
  expect(acceptLabAppointment).toHaveBeenCalledExactlyOnceWith(labProposal.proposalId);

  await act(async () => booking.resolve(confirmedLabAppointment));
  const slot = chat.getByRole("region", { name: catalogs.fr["chat.labProposal.confirmed"] });
  expect(within(slot).getByText("jeudi 3 décembre · 10:00 – 10:30")).toBeDefined();
  expect(chat.queryByRole("alert")).toBeNull();
});

it("opens normal Chat without requesting the lab proposal when demo is off", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "0");
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { container } = await mount(await Page({ searchParams: Promise.resolve({ from: "lab" }) }));
  expect(container.querySelector(".ui-transcript")).toBeNull();
  expect(document.activeElement).toBe(composerField(container));
  expect(proposeLabAppointment).not.toHaveBeenCalled();
  expect(acceptLabAppointment).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("does not request the lab proposal after unmounting", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const page = await Page({ searchParams: Promise.resolve({ from: "lab" }) });
  const { root } = createMount();
  act(() => root.render(createElement(StrictMode, null, page)));
  act(() => root.unmount());
  await act(async () => {});
  expect(proposeLabAppointment).not.toHaveBeenCalled();
});

it("shows the common error when the lab proposal cannot be accepted again", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  vi.mocked(proposeLabAppointment).mockResolvedValue(labProposal);
  vi.mocked(acceptLabAppointment).mockResolvedValue({ kind: "error" });
  const { container } = await mount(await Page({ searchParams: Promise.resolve({ from: "lab" }) }));
  const chat = within(container);
  await act(async () => chat.getByRole("button", { name: catalogs.fr["booking.title"] }).click());
  expect(chat.getByRole("alert").textContent).toBe(catalogs.fr["common.error"]);
  expect(chat.queryByRole("region", { name: catalogs.fr["chat.labProposal.confirmed"] })).toBeNull();
});

it.each([
  { discuss: "arbitrary prompt" },
  { discuss: ["sleep", "sleep"] },
])("ignores an unrecognized discussion value $discuss", async ({ discuss }) => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { container } = await mount(await Page({ searchParams: Promise.resolve({ discuss }) }));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(composerField(container).value).toBe("");
});

it("paints the Steve link on Home and the field in chat", async () => {
  const canvas = designTokens.color.canvas;
  const style = document.createElement("style");
  // happy-dom cannot resolve calc() on custom properties: the composer hairline is xs / 4 = 1px.
  style.textContent = organismsCss.replaceAll("calc(var(--space-scale-xs) / 4)", "1px") + templatesCss;
  document.head.append(style);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );
  try {
    const home = await mount(await RootLayout({ children: createElement(LocaleProvider, { locale: "fr", children: createElement(HomeScreen, homeTestProps) }) }));
    const call = home.container.querySelector(".ui-pill-nav__steve");
    if (!(call instanceof HTMLElement)) {
      throw new Error("missing home Steve button");
    }
    expect(getComputedStyle(call).display).toBe("grid");
    expect(call.getAttribute("aria-label")).toBe("Steve");
    expect(home.container.querySelector(".ui-composer textarea")).toBeNull();
    await act(async () => home.root.unmount());
    const view = await mount(await RootLayout({ children: createElement(ChatPage, { mode: "conversation" }) }));
    const field = composerField(view.container);
    const sheet = field.closest(".ui-detail-template > .ui-sheet");
    if (!(sheet instanceof HTMLElement)) throw new Error("missing conversation sheet");
    const sheetStyle = getComputedStyle(sheet);
    expect(sheetStyle.display).toBe("flex");
    expect(sheetStyle.minBlockSize).toMatch(/^0(?:px)?$/);
    expect(sheetStyle.padding).toBe("0px");
    expect(view.container.querySelector('.ui-template-header [aria-label="Profil"]')).toBeNull();
    await act(async () => setField(field, "Hello"));
    const send = view.container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
    if (!(send instanceof HTMLButtonElement)) throw new Error("missing send button");
    await act(async () => send.click());
    const dock = view.container.querySelector(
      ".ui-detail-template > .ui-sheet > .chat-dock .ui-composer__field",
    );
    if (!(dock instanceof HTMLElement)) {
      throw new Error("missing chat composer");
    }
    expect(channels(getComputedStyle(dock).backgroundColor)).toBe(
      channels(canvas),
    );
    expect(getComputedStyle(dock).borderTopWidth).toBe("1px");
  } finally {
    style.remove();
    document.documentElement.removeAttribute("style");
  }
});

it("starts one live call from an empty conversation and shows its connection status", async () => {
  const call = await mountCall();
  expect(call.container.querySelector(".ui-chat-thread-call")).not.toBeNull();
  await clickCallControl(call.container, ".ui-chat-thread-call");
  expect(call.start).toHaveBeenCalledExactlyOnceWith([]);
  expect(call.container.querySelector(".ui-call-bar [role='status']")?.textContent)
    .toBe("Connecting…");
  expect(call.container.querySelectorAll(".ui-transcript li")).toHaveLength(0);
  expect(call.container.querySelector(".ui-call-bar img")?.getAttribute("src"))
    .toBe("/demo/steve-call-avatar.webp");
  expect(call.container.querySelector<HTMLButtonElement>('[aria-label="Mute mic"]')?.disabled)
    .toBe(true);
  await call.connect();
  expect(call.container.querySelector(".ui-call-bar__wave")?.getAttribute("data-activity"))
    .toBe("listening");
  await call.emit({ type: "response.created", responseId: "reply" });
  expect(call.container.querySelector(".ui-call-bar__wave")?.getAttribute("data-activity"))
    .toBe("speaking");
  expect(call.container.querySelector(".ui-call-bar__status span")?.textContent).toBe("Steve is speaking");
});

it("says the call is a voiceless demo when the session is mocked", async () => {
  const call = await mountCall(undefined, true);
  await clickCallControl(call.container, ".ui-chat-thread-call");
  expect(call.container.querySelector(".ui-call-bar__status strong")?.textContent).toBe("Demo mode");
  expect(call.container.querySelector(".ui-call-bar__status span")?.textContent)
    .toBe("Voice off");
  expect(call.container.querySelector(".ui-call-bar__wave")).toBeNull();
  expect(call.container.querySelector<HTMLButtonElement>('[aria-label="Mute mic"]')?.disabled)
    .toBe(true);
  await clickCallControl(call.container, ".ui-call-bar__end");
  expect(call.end).toHaveBeenCalledExactlyOnceWith("hang-up");
});

it("starts one live call from the thread header with the current text history", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
  ));
  const call = await mountCall();
  await openConversation(call, "en");
  await clickCallControl(call.container, ".ui-chat-thread-call");
  expect(call.start).toHaveBeenCalledExactlyOnceWith([
    { role: "user", content: "Hello" },
    { role: "assistant", content: "D'accord." },
  ]);
  expect(call.container.querySelector(".ui-chat-thread-call")).toBeNull();
});

it("does not start a live call while leaving the thread", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
  ));
  const call = await mountCall();
  const back = await openConversation(call, "en");
  await act(async () => back.click());
  await clickCallControl(call.container, ".ui-chat-thread-call");
  expect(call.start).not.toHaveBeenCalled();
});

it("hangs up an active call before leaving the conversation", async () => {
  stubReducedMotion();
  const call = await mountCall();
  await clickCallControl(call.container, ".ui-chat-thread-call");
  await call.connect();
  await act(async () => closeLink(call.container).click());
  expect(call.end).toHaveBeenCalledExactlyOnceWith("hang-up");
  expect(call.container.querySelector(".ui-call-bar")).toBeNull();
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("mutes and unmutes the live call and removes the bar on hang-up", async () => {
  const call = await mountCall();
  await clickCallControl(call.container, ".ui-chat-thread-call");
  await call.connect();
  const mute = await clickCallControl(call.container, '[aria-label="Mute mic"]');
  expect(mute.getAttribute("aria-pressed")).toBe("true");
  expect(call.container.querySelector(".ui-call-bar__status span")?.textContent).toBe("Mic muted");
  await clickCallControl(call.container, '[aria-label="Mute mic"]');
  expect(call.setMuted.mock.calls).toEqual([[true], [false]]);
  expect(mute.getAttribute("aria-pressed")).toBe("false");
  await clickCallControl(call.container, ".ui-call-bar__end");
  expect(call.end).toHaveBeenCalledExactlyOnceWith("hang-up");
  expect(call.container.querySelector(".ui-call-bar")).toBeNull();
  // The call started from the chat bar, so hanging up lands back on it.
  expect(call.container.querySelector(".ui-composer textarea")).not.toBeNull();
});

it("replaces live transcripts in place and keeps emergency sentences and actions visible", async () => {
  const call = await mountCall(async () => ({
    label: "emergency",
    calls: [{ type: "call", number: "3114" }, { type: "call", number: "15" }],
  }));
  await clickCallControl(call.container, ".ui-chat-thread-call");
  await call.connect();
  await call.emit({ type: "input.transcription_updated", itemId: "turn", text: "Brouillon" });
  expect(call.container.querySelector(".ui-message-bubble--user")?.textContent).toBe("Brouillon");
  const toggle = await clickCallControl(call.container, '[aria-label="Show transcript"]');
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(call.container.querySelector(".ui-message-bubble--user")).toBeNull();

  await call.emit({ type: "input.transcription_completed", itemId: "turn", text: "Phrase finale" });
  expect(call.container.querySelector(".ui-message-bubble--user")).toBeNull();
  expect([...call.container.querySelectorAll(".ui-chat-agent-text p")].map((p) => p.textContent))
    .toEqual([call3114Now, call15Now]);
  expect([...call.container.querySelectorAll(".chat-emergency-calls a")].map((link) =>
    [link.textContent, link.getAttribute("href")],
  )).toEqual([["Call 3114", "tel:3114"], ["Call 15", "tel:15"]]);

  await clickCallControl(call.container, '[aria-label="Show transcript"]');
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect([...call.container.querySelectorAll(".ui-message-bubble--user")].map((p) => p.textContent))
    .toEqual(["Phrase finale"]);
  expect(call.container.querySelector(".ui-transcript__row--user + .ui-transcript__row--agent")).not.toBeNull();
  await call.emit({ type: "input.transcription_updated", itemId: "silence", text: "Start" });
  await call.emit({ type: "input.transcription_completed", itemId: "silence", text: "" });
  expect(call.container.querySelectorAll(".ui-message-bubble--user")).toHaveLength(1);
  await call.emit({ type: "input.transcription_updated", itemId: "draft", text: "Inachevé" });
  expect(call.container.querySelectorAll(".ui-message-bubble--user")).toHaveLength(2);
  await clickCallControl(call.container, '[aria-label="Show transcript"]');
  await clickCallControl(call.container, ".ui-call-bar__end");
  expect([...call.container.querySelectorAll(".ui-message-bubble--user")].map((p) => p.textContent))
    .toEqual(["Phrase finale"]);
  expect(call.container.querySelectorAll(".chat-emergency-calls a")).toHaveLength(2);
  await clickCallControl(call.container, ".ui-chat-thread-call");
  expect(call.start).toHaveBeenLastCalledWith([
    { role: "user", content: "Phrase finale" },
    { role: "assistant", content: `${call3114Now} ${call15Now}` },
  ]);
  await clickCallControl(call.container, '[aria-label="Show transcript"]');
  expect([...call.container.querySelectorAll(".ui-message-bubble--user")].map((p) => p.textContent))
    .toEqual(["Phrase finale"]);
});

it("shows offered phone actions without forcing speech", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
  );
  vi.stubGlobal("fetch", fetch);
  const call = await mountCall(async () => ({
    label: "self-care",
    calls: [{ type: "call", number: "3114" }],
  }));
  await clickCallControl(call.container, ".ui-chat-thread-call");
  await call.connect();
  await call.emit({ type: "input.transcription_completed", itemId: "turn", text: "Je cherche à qui parler" });
  expect(call.container.querySelector('.chat-emergency-calls a[href="tel:3114"]')?.textContent)
    .toBe("Call 3114");
  expect(call.container.querySelector(".ui-chat-agent-text")).toBeNull();
  expect(call.forceMessage).not.toHaveBeenCalled();
  await clickCallControl(call.container, ".ui-call-bar__end");
  await openConversation(call, "en");
  const requestBody: unknown = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
  expect(requestBody).toEqual({
    messages: [
      { role: "user", content: "Je cherche à qui parler", voice: true },
      { role: "user", content: "Hello" },
    ],
    locale: "en",
  });
});

it("posts consecutive finalized call turns in order when the thread continues in text", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
  );
  vi.stubGlobal("fetch", fetch);
  const triage = vi.fn<NonNullable<liveCall.CallDeps["triage"]>>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ label: "emergency", calls: [{ type: "call", number: "15" }] });
  const call = await mountCall(triage);
  await clickCallControl(call.container, ".ui-chat-thread-call");
  await call.connect();
  await call.emit({ type: "input.transcription_completed", itemId: "first", text: "Vous m'entendez ?" });
  await call.emit({ type: "input.transcription_completed", itemId: "second", text: "J'ai besoin d'aide." });
  await clickCallControl(call.container, ".ui-call-bar__end");
  await openConversation(call, "en");
  expect(fetch.mock.calls[0]?.[0]).toBe("/api/chat");
  const requestBody: unknown = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
  expect(requestBody).toEqual({
    messages: [
      { role: "user", content: "Vous m'entendez ?", voice: true },
      { role: "user", content: "J'ai besoin d'aide.", voice: true },
      { role: "assistant", content: call15Now, voice: true },
      { role: "user", content: "Hello" },
    ],
    locale: "en",
  });
});

async function mountCall(triage?: liveCall.CallDeps["triage"], mockSocket = false) {
  const createLiveCall = liveCall.createLiveCall;
  const start = vi.fn<liveCall.LiveCallController["start"]>();
  const setMuted = vi.fn<liveCall.LiveCallController["setMuted"]>();
  const end = vi.fn<liveCall.LiveCallController["end"]>();
  vi.spyOn(liveCall, "createLiveCall").mockImplementation((deps) => {
    const controller = createLiveCall(deps);
    return {
      ...controller,
      start: start.mockImplementation(controller.start),
      setMuted: setMuted.mockImplementation(controller.setMuted),
      end: end.mockImplementation(controller.end),
    };
  });
  let socket: RealtimeSocketOptions | undefined;
  const forceMessage = vi.fn();
  const callDeps = createBrowserCallDeps({
    fetchToken: async () => ({ value: "test" }),
    startAudio: async () => ({
      generation: 0,
      enqueue() {},
      setMuted() {},
      close() {},
      playedMs: () => 0,
      discardResponse() {},
      flush: () => ({ generation: 0, responseId: undefined, itemId: undefined, playedMs: 0 }),
    }),
    connect: (options) => {
      socket = options;
      return {
        mock: mockSocket,
        sendAudio() {},
        close() {},
        truncate() {},
        cancelResponse() {},
        updateInstructions() {},
        forceMessage,
      };
    },
    now: () => 0,
    setTimeout: () => 0,
    clearTimeout() {},
    triage: triage ?? (async () => null),
  });
  const view = await mount(createElement(LocaleProvider, { locale: "en", children: createElement(ChatPage, { mode: "conversation", callDeps }) }));
  function currentSocket() {
    if (socket === undefined) throw new Error("missing live socket");
    return socket;
  }
  return {
    ...view, start, setMuted, end, forceMessage,
    connect: () => act(async () => currentSocket().onOpen?.()),
    emit: (event: Parameters<RealtimeSocketOptions["onEvent"]>[0]) =>
      act(async () => currentSocket().onEvent(event)),
  };
}

async function clickCallControl(container: ParentNode, selector: string) {
  const button = container.querySelector(selector);
  if (!(button instanceof HTMLButtonElement)) throw new Error(`missing call control ${selector}`);
  await act(async () => button.click());
  return button;
}

it("fills each message avatar with its photo and drops the white frame", async () => {
  const style = document.createElement("style");
  style.textContent = organismsCss;
  document.head.append(style);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );
  try {
    const view = await mount(await RootLayout({ children: createElement(ChatPage, { mode: "conversation" }) }));
    const field = writingField(view.container);
    if (!(field instanceof HTMLTextAreaElement)) {
      throw new Error("missing composer");
    }
    await act(async () => {
      setField(field, "Hello");
    });
    const send = view.container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
    if (!(send instanceof HTMLButtonElement)) {
      throw new Error("missing send button");
    }
    await act(async () => {
      send.click();
    });
    const avatars = [
      view.container.querySelector(".ui-transcript__row--agent .ui-chat-avatar"),
      view.container.querySelector(".ui-transcript__row--user .ui-chat-avatar"),
    ];
    for (const avatar of avatars) {
      if (!(avatar instanceof HTMLElement)) {
        throw new Error("missing message avatar");
      }
      const image = avatar.querySelector("img");
      if (!(image instanceof HTMLImageElement)) {
        throw new Error("missing avatar photo");
      }
      expect(image.alt).toBe("");
      const frame = getComputedStyle(avatar);
      const photo = getComputedStyle(image);
      expect(photo.objectFit).toBe("cover");
      expect(photo.borderRadius).toBe(designTokens.radius.sm);
      expect(frame.boxSizing).toBe("border-box");
      expect(frame.width).toBe("32px");
      expect(frame.height).toBe("32px");
      expect(filledImageBox(frame, photo)).toEqual({
        width: side(frame.width),
        height: side(frame.height),
      });
      expect(clear(frame.backgroundColor)).toBe(true);
    }
  } finally {
    style.remove();
    document.documentElement.removeAttribute("style");
  }
});

it.each([
  {
    locale: "fr",
    placeholder: "Posez votre question",
    label: "Message pour Steve",
    attach: "Ajouter une pièce jointe",
    send: "Envoyer",
    dictate: "Dicter un message",
    stopDictation: "Arrêter la dictée",
    typeMessage: "Écrire un message",
  },
  {
    locale: "en",
    placeholder: "Ask anything",
    label: "Message for Steve",
    attach: "Add an attachment",
    send: "Send",
    dictate: "Dictate a message",
    stopDictation: "Stop dictation",
    typeMessage: "Type a message",
  },
] as const)("shows the composer copy and disclaimer in $locale", async (copy) => {
  const page = createElement(ChatPage, { mode: "conversation" });
  const localizedPage = createElement(LocaleProvider, { locale: copy.locale, children: page });
  vi.stubGlobal("isSecureContext", false);
  const view = await mount(localizedPage);
  const chat = within(view.container);
  const field = chat.getByRole<HTMLTextAreaElement>("textbox", { name: copy.label });
  expect(field.placeholder).toBe(copy.placeholder);
  expect(chat.getByRole("button", { name: copy.attach })).toBeDefined();
  expect(chat.getByRole("button", { name: copy.typeMessage })).toBeDefined();

  const disclaimer = view.container.querySelector(".chat-disclaimer");
  if (!(disclaimer instanceof HTMLElement)) {
    throw new Error("missing disclaimer");
  }
  expect(disclaimer.textContent).toBe(
    "Steve is not a doctor and does not diagnose.",
  );
  expect(disclaimer.textContent).not.toMatch(/\d/);

  await act(async () => setField(field, "Hello"));
  expect(chat.getByRole("button", { name: copy.send })).toBeDefined();

  installDictation();
  const dictation = within((await mount(localizedPage)).container);
  const dictate = dictation.getByRole("button", { name: copy.dictate });
  await act(async () => dictate.click());
  expect(dictation.getByRole("button", { name: copy.stopDictation })).toBe(dictate);
});

it("shows the suggestion and the reply after a chip tap", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({
        reply: "Je peux vous aider à préparer ça.",
        mocked: true,
        model: "mock",
      }),
    ),
  );
  const view = await mount();
  await openConversation(view);

  expect(view.container.querySelector(".ui-message-bubble--user")?.textContent).toContain(
    "Hello",
  );
  expect(view.container.querySelector(".ui-chat-typing")).toBeNull();
  expect(view.container.textContent).toContain("Je peux vous aider à préparer ça.");
  expect(view.container.querySelector('[aria-label="Fermer"]')).not.toBeNull();
});

it("renders an assistant bubble without a model label, a speak button, or a footer", async () => {
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      cancel() {},
      getVoices() {
        return [];
      },
      speak() {},
      addEventListener() {},
      removeEventListener() {},
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({
        reply: "Tu peux contacter le secrétariat.",
        mocked: false,
        model: "openai/gpt-6.1-terra",
      }),
    ),
  );
  try {
    const view = await mount();
    await openConversation(view);

    const bubble = view.container.querySelector(".ui-message-bubble--agent");
    if (!(bubble instanceof HTMLElement)) {
      throw new Error("missing assistant bubble");
    }
    expect({
      text: bubble.textContent,
      buttons: bubble.querySelectorAll("button").length,
      footers: [...bubble.querySelectorAll("footer")].map((node) => node.innerHTML),
      children: [...bubble.children].map((child) => child.tagName),
    }).toEqual({
      text: "Tu peux contacter le secrétariat.",
      buttons: 0,
      footers: [],
      children: ["DIV"],
    });
  } finally {
    Reflect.deleteProperty(window, "speechSynthesis");
  }
});

it("slides the column down on exit", () => {
  expect(organismsCss).toContain(
    "animation: chat-column-out calc(var(--motion-duration-fast) * 2) var(--motion-easing-standard) both;",
  );
  expect(organismsCss).toContain("transform: translateY(var(--space-scale-md));");
});

it("sends the draft when Enter is pressed", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({
      reply: "D'accord.",
      mocked: false,
      model: "mock",
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const view = await mount();
  const field = composerField(view.container);

  await act(async () => {
    setField(field, "Hello");
  });
  await act(async () => {
    pressEnter(field);
  });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(view.container.querySelector(".ui-message-bubble--user")?.textContent).toContain(
    "Hello",
  );
});

it("keeps the conversation visible until the close animation ends", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const view = await mount();
  const back = await openConversation(view);
  const field = composerField(view.container);
  await act(async () => {
    setField(field, "brouillon");
  });

  await act(async () => {
    back.click();
  });

  const column = columnOf(view.container);
  expect(column.classList.contains("chat-column-leave")).toBe(true);
  expect(view.container.querySelector(".chat-greeting")).toBeNull();
  expect(view.container.querySelector(".ui-transcript")?.textContent).toContain(
    "Hello",
  );
  expect(field.value).toBe("brouillon");
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => {
    endColumnExit(column);
  });

  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("returns to the origin when the exit animation never ends", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const view = await mount(await Page({ searchParams: Promise.resolve({ from: "documents" }) }));
  const back = await openConversation(view);

  await act(async () => {
    back.click();
  });

  expect(columnOf(view.container).classList.contains("chat-column-leave")).toBe(
    true,
  );
  expect(view.container.querySelector(".chat-greeting")).toBeNull();
  expect(router.replace).not.toHaveBeenCalled();
  await act(async () => {
    vi.advanceTimersByTime(239);
  });
  expect(view.container.querySelector(".chat-greeting")).toBeNull();
  expect(view.container.querySelector(".ui-transcript")?.textContent).toContain(
    "Hello",
  );
  expect(router.replace).not.toHaveBeenCalled();
  await act(async () => {
    vi.advanceTimersByTime(1);
  });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/documents");

  await act(async () => {
    endColumnExit(columnOf(view.container));
  });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/documents");
});

it("closes once without an animation when motion is reduced", async () => {
  stubReducedMotion();
  stubReply();
  const view = await mount();
  const back = await openConversation(view);

  await act(async () => {
    back.click();
    back.click();
  });

  expect(view.container.querySelector(".chat-column-leave")).toBeNull();
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("closes once when the close link is activated twice", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const view = await mount();
  const back = await openConversation(view);

  await act(async () => {
    back.click();
    back.click();
  });

  const column = columnOf(view.container);
  expect(column.classList.contains("chat-column-leave")).toBe(true);
  expect(view.container.querySelector(".chat-greeting")).toBeNull();
  await act(async () => {
    endColumnExit(column);
    endColumnExit(column);
    vi.advanceTimersByTime(240);
  });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("ignores a child animationend while the column exit plays", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const view = await mount();
  const back = await openConversation(view);

  await act(async () => {
    back.click();
  });

  const column = columnOf(view.container);
  const thread = view.container.querySelector(".ui-transcript");
  if (!(thread instanceof HTMLElement)) {
    throw new Error("missing thread");
  }

  await act(async () => {
    thread.dispatchEvent(
      new AnimationEvent("animationend", {
        animationName: "chat-enter-fade",
        bubbles: true,
      }),
    );
    thread.dispatchEvent(
      new AnimationEvent("animationend", {
        animationName: "chat-column-out",
        bubbles: true,
      }),
    );
    column.dispatchEvent(
      new AnimationEvent("animationend", {
        animationName: "chat-enter-fade",
        bubbles: true,
      }),
    );
  });

  expect(column.classList.contains("chat-column-leave")).toBe(true);
  expect(view.container.querySelector(".chat-greeting")).toBeNull();
  expect(thread.textContent).toContain("Hello");
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => {
    endColumnExit(column);
  });

  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it("does not send when Enter is pressed during the column exit", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({
      reply: "D'accord.",
      mocked: false,
      model: "mock",
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const view = await mount();
  const back = await openConversation(view);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => {
    vi.advanceTimersByTime(700);
  });
  await act(async () => {
    vi.advanceTimersByTime(1400);
  });
  const field = composerField(view.container);

  await act(async () => {
    setField(field, "Pharmacie de garde");
  });
  await act(async () => {
    back.click();
  });
  await act(async () => {
    pressEnter(field);
  });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(view.container.querySelectorAll(".ui-message-bubble--user")).toHaveLength(1);
  expect(columnOf(view.container).classList.contains("chat-column-leave")).toBe(
    true,
  );
  expect(field.value).toBe("Pharmacie de garde");

  await act(async () => {
    endColumnExit(columnOf(view.container));
  });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
  await act(async () => view.root.unmount());

  const reopened = await mount();
  const reopenedField = composerField(reopened.container);
  expect(reopenedField.value).toBe("");
  await act(async () => {
    setField(reopenedField, "Pharmacie de garde");
  });
  await act(async () => {
    pressEnter(reopenedField);
  });

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(reopened.container.querySelector(".ui-message-bubble--user")?.textContent).toContain(
    "Pharmacie de garde",
  );
});

it("clears the pending exit timeout when the route unmounts", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const first = await mount();
  await act(async () => closeLink(first.container).click());
  await act(async () => first.root.unmount());
  await act(async () => { vi.advanceTimersByTime(100); });

  const second = await mount(await Page({ searchParams: Promise.resolve({ from: "agenda" }) }));
  await act(async () => closeLink(second.container).click());
  await act(async () => { vi.advanceTimersByTime(140); });
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => endColumnExit(columnOf(second.container)));
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/agenda");
});

it("stops dictation when closing starts", async () => {
  installDictation();
  stubReply();
  const view = await mount();
  await openConversation(view);
  expect(dictateButton(view.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.dictate"],
  );

  await act(async () => {
    activateDictationFromKeyboard(dictateButton(view.container));
  });
  expect(dictateButton(view.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.stopDictation"],
  );

  await act(async () => {
    closeLink(view.container).click();
  });

  expect(dictateButton(view.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.dictate"],
  );
  expect(columnOf(view.container).classList.contains("chat-column-leave")).toBe(
    true,
  );
});

it("does not start dictation from the keyboard while the column exit plays", async () => {
  installDictation();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const view = await mount();
  const back = await openConversation(view);
  expect(dictateButton(view.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.dictate"],
  );

  await act(async () => {
    back.click();
  });
  await act(async () => {
    activateDictationFromKeyboard(dictateButton(view.container));
  });

  expect(dictateButton(view.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.dictate"],
  );
  expect(columnOf(view.container).classList.contains("chat-column-leave")).toBe(
    true,
  );

  await act(async () => {
    endColumnExit(columnOf(view.container));
  });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
  await act(async () => view.root.unmount());
  const reopened = await mount();

  await act(async () => {
    activateDictationFromKeyboard(dictateButton(reopened.container));
  });
  expect(dictateButton(reopened.container).getAttribute("aria-label")).toBe(
    catalogs.fr["chat.composer.stopDictation"],
  );
});

it("keeps the keyboard pin while the column exit plays", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubReply();
  const viewport = installViewport({
    height: 844,
    offsetTop: 0,
    innerHeight: 844,
  });
  try {
    const view = await mount();
    await flushFrame();
    const back = await openConversation(view);
    const page = view.container.querySelector(".chat-page");
    if (!(page instanceof HTMLElement)) {
      throw new Error("missing chat page");
    }
    viewport.height = 420;
    viewport.offsetTop = 180;
    await fireViewport(viewport);
    await act(async () => {
      back.click();
    });
    viewport.height = 400;
    viewport.offsetTop = 200;
    await fireViewport(viewport);
    expect(columnOf(view.container).classList.contains("chat-column-leave")).toBe(
      true,
    );
    expect({
      top: page.style.top,
      height: page.style.height,
      transform: page.style.transform,
      keyboard: page.hasAttribute("data-keyboard-open"),
    }).toEqual({
      top: "200px",
      height: "400px",
      transform: "",
      keyboard: true,
    });
    expect(view.container.querySelector(".chat-greeting")).toBeNull();
    expect(view.container.querySelector(".ui-transcript")?.textContent).toContain(
      "Hello",
    );
    expect(router.replace).not.toHaveBeenCalled();
  } finally {
    viewport.restore();
  }
});

it("pins the chat page to the visual viewport when the keyboard resizes it", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({
        reply: "Je peux vous aider à préparer ça.",
        mocked: true,
        model: "mock",
      }),
    ),
  );
  const listeners = new Map<string, EventListener[]>();
  const viewport = {
    height: 844,
    offsetTop: 0,
    scale: 1,
    addEventListener(type: string, listener: EventListener) {
      const current = listeners.get(type) ?? [];
      current.push(listener);
      listeners.set(type, current);
    },
    removeEventListener(type: string, listener: EventListener) {
      const current = listeners.get(type) ?? [];
      listeners.set(
        type,
        current.filter((item) => item !== listener),
      );
    },
  };
  const previous = Object.getOwnPropertyDescriptor(window, "visualViewport");
  const previousInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: viewport,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: 844,
  });
  const style = document.createElement("style");
  style.textContent = organismsCss;
  document.head.append(style);
  try {
    const view = await mount();
    await flushFrame();
    const field = writingField(view.container);
    if (!(field instanceof HTMLTextAreaElement)) {
      throw new Error("missing composer");
    }
    await act(async () => {
      setField(field, "Hello");
    });
    const send = view.container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
    if (!(send instanceof HTMLButtonElement)) {
      throw new Error("missing send button");
    }
    await act(async () => send.click());
    const page = view.container.querySelector(".chat-page");
    const thread = view.container.querySelector(".chat-scroll");
    const disclaimer = view.container.querySelector(
      ".ui-detail-template > .ui-sheet > .chat-dock .chat-disclaimer",
    );
    if (
      !(page instanceof HTMLElement) ||
      !(thread instanceof HTMLElement) ||
      !(disclaimer instanceof HTMLElement)
    ) {
      throw new Error("missing chat shell");
    }
    const scrolled = trackScroll(thread, threadLength);
    scrolled.top = 0;
    viewport.height = 420;
    viewport.offsetTop = 180;
    page.style.transform = "translateY(12px)";
    await act(async () => {
      for (const listener of listeners.get("resize") ?? []) {
        listener(new Event("resize"));
      }
      for (const listener of listeners.get("scroll") ?? []) {
        listener(new Event("scroll"));
      }
    });
    await flushFrame();
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect({
      top: page.style.top,
      height: page.style.height,
      transform: page.style.transform,
      position: getComputedStyle(page).position,
      disclaimer: getComputedStyle(disclaimer).display,
      scrollTop: scrolled.top,
      overflow: document.documentElement.style.overflow,
      overscroll: document.documentElement.style.overscrollBehavior,
    }).toEqual({
      top: "180px",
      height: "420px",
      transform: "",
      position: "fixed",
      disclaimer: "none",
      scrollTop: thread.scrollHeight - thread.clientHeight,
      overflow: "hidden",
      overscroll: "none",
    });
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(window, "visualViewport");
    } else {
      Object.defineProperty(window, "visualViewport", previous);
    }
    if (previousInnerHeight === undefined) {
      Reflect.deleteProperty(window, "innerHeight");
    } else {
      Object.defineProperty(window, "innerHeight", previousInnerHeight);
    }
    style.remove();
  }
});

it("does not jump to the latest message when the viewport resizes while older messages are on screen", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    scrolled.top = 0;
    viewport.setInnerHeight(700);
    viewport.height = 690;
    viewport.offsetTop = 24;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("keeps the latest reply visible when the viewport resizes at the bottom of the thread", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    scrolled.top = threadLength - thread.clientHeight;
    viewport.setInnerHeight(700);
    viewport.height = 690;
    viewport.offsetTop = 12;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
  } finally {
    viewport.restore();
  }
});

it("keeps the latest reply visible when the keyboard opens at the bottom of the thread", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    scrolled.top = threadLength - thread.clientHeight;
    viewport.height = 420;
    viewport.offsetTop = 180;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
  } finally {
    viewport.restore();
  }
});

it("does not jump to the latest message when the keyboard closes over older messages", async () => {
  stubReply();
  const viewport = installViewport({ height: 420, offsetTop: 180, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    scrolled.top = 0;
    viewport.height = 844;
    viewport.offsetTop = 0;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("does not open the keyboard or scroll when a pinch zoom shortens the visual viewport", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    scrolled.top = 0;
    viewport.scale = 1.2;
    viewport.height = 700;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("does not scroll when the keyboard stays open over older messages", async () => {
  stubReply();
  const viewport = installViewport({ height: 420, offsetTop: 180, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    scrolled.top = 0;
    viewport.height = 380;
    viewport.offsetTop = 200;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("keeps a mid-thread reader in place when zoom returns to 1x with the keyboard still open", async () => {
  stubReply();
  const viewport = installViewport({ height: 420, offsetTop: 180, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    scrolled.top = 0;
    viewport.scale = 1.2;
    viewport.height = 350;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1;
    viewport.height = 420;
    viewport.offsetTop = 180;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("does not scroll a mid-thread reader when the keyboard closes while zoomed and the user zooms out", async () => {
  stubReply();
  const viewport = installViewport({ height: 420, offsetTop: 180, innerHeight: 844 });
  try {
    const { page, scrolled } = await scrolledThread();
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    scrolled.top = 0;
    viewport.scale = 1.2;
    viewport.height = 350;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.height = 700;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1;
    viewport.height = 844;
    viewport.offsetTop = 0;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("does not scroll a mid-thread reader when the keyboard opens while zoomed and the user zooms out", async () => {
  stubReply();
  const viewport = installViewport({
    height: 700,
    offsetTop: 0,
    innerHeight: 844,
    scale: 1.2,
  });
  try {
    const { page, scrolled } = await scrolledThread();
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    scrolled.top = 0;
    viewport.height = 350;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1;
    viewport.height = 420;
    viewport.offsetTop = 180;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(0);
  } finally {
    viewport.restore();
  }
});

it("scrolls a mid-thread reader when a pinch with no keyboard is followed by the keyboard at 1x", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    scrolled.top = 0;
    viewport.scale = 1.2;
    viewport.height = 700;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1;
    viewport.height = 420;
    viewport.offsetTop = 180;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
  } finally {
    viewport.restore();
  }
});

it("scrolls a reader within 80px of the bottom and leaves a reader past that gap", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    const client = thread.clientHeight;
    scrolled.top = threadLength - client - 80;
    viewport.offsetTop = 16;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
    scrolled.top = threadLength - client - 81;
    viewport.offsetTop = 32;
    await fireViewport(viewport);
    expect(scrolled.top).toBe(threadLength - client - 81);
  } finally {
    viewport.restore();
  }
});

it("leaves the keyboard closed at a 120px gap and opens it at 121px", async () => {
  stubReply();
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    scrolled.top = 0;
    viewport.height = 724;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.height = 723;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
  } finally {
    viewport.restore();
  }
});

it("does not scroll at scale 1.01 and scrolls at scale 1.0099 when the keyboard is open", async () => {
  stubReply();
  const viewport = installViewport({ height: 1000, offsetTop: 0, innerHeight: 1000 });
  try {
    const { page, thread, scrolled } = await scrolledThread();
    scrolled.top = 0;
    viewport.scale = 1.01;
    viewport.height = 800;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1;
    viewport.height = 1000;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(false);
    expect(scrolled.top).toBe(0);
    viewport.scale = 1.0099;
    viewport.height = 800;
    await fireViewport(viewport);
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(scrolled.top).toBe(thread.scrollHeight - thread.clientHeight);
  } finally {
    viewport.restore();
  }
});

it("restores page scroll when the chat unmounts", async () => {
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  const html = document.documentElement;
  const body = document.body;
  const previous = {
    htmlOverflow: html.style.overflow,
    bodyOverflow: body.style.overflow,
    htmlOverscroll: html.style.overscrollBehavior,
    bodyOverscroll: body.style.overscrollBehavior,
  };
  html.style.overflow = "visible";
  body.style.overflow = "scroll";
  html.style.overscrollBehavior = "auto";
  body.style.overscrollBehavior = "contain";
  try {
    const view = await mount();
    await flushFrame();
    expect(html.style.overflow).toBe("hidden");
    expect(body.style.overflow).toBe("hidden");
    expect(html.style.overscrollBehavior).toBe("none");
    expect(body.style.overscrollBehavior).toBe("none");
    await unmount(view);
    expect(html.style.overflow).toBe("visible");
    expect(body.style.overflow).toBe("scroll");
    expect(html.style.overscrollBehavior).toBe("auto");
    expect(body.style.overscrollBehavior).toBe("contain");
  } finally {
    viewport.restore();
    html.style.overflow = previous.htmlOverflow;
    body.style.overflow = previous.bodyOverflow;
    html.style.overscrollBehavior = previous.htmlOverscroll;
    body.style.overscrollBehavior = previous.bodyOverscroll;
  }
});

it("stops following the visual viewport after the chat unmounts", async () => {
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const view = await mount();
    await flushFrame();
    const page = view.container.querySelector(".chat-page");
    if (!(page instanceof HTMLElement)) {
      throw new Error("missing chat page");
    }
    await unmount(view);
    expect(page.style.height).toBe("");
    viewport.height = 320;
    viewport.offsetTop = 40;
    await fireViewport(viewport);
    expect(page.style.top).toBe("");
    expect(page.style.height).toBe("");
  } finally {
    viewport.restore();
  }
});

it("drops a late reply after closing starts and before navigation completes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const reply = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => reply.promise));
  const view = await mount();
  const close = await openConversation(view);
  expect(view.container.querySelector(".ui-transcript")?.textContent).toContain("Hello");

  await act(async () => close.click());
  expect(view.container.querySelector(".chat-column-leave")).not.toBeNull();
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => {
    reply.resolve(Response.json({ reply: "Réponse tardive.", mocked: true, model: "mock" }));
    await reply.promise;
  });
  expect(view.container.textContent).not.toContain("Réponse tardive.");
  expect(view.container.querySelector(".ui-chat-badge")).toBeNull();

  await act(async () => { vi.advanceTimersByTime(240); });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
});

it.each([
  { locale: "fr", label: "Nouveau message" },
  { locale: "en", label: "New message" },
] as const)("keeps the scroll position and shows a new-message pill in $locale when a reply arrives above the bottom", async ({ locale, label }) => {
  const session = await pendingThread(locale);
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    const pill = newMessagePill(session.container);
    const dock = session.container.querySelector(".ui-detail-template > .ui-sheet > .chat-dock");
    expect(dock instanceof HTMLElement).toBe(true);
    expect({
      text: pill?.textContent ?? null,
      label: pill?.getAttribute("aria-label") ?? null,
      type: pill?.getAttribute("type") ?? null,
      live: pill?.closest("[aria-live]")?.getAttribute("aria-live") ?? null,
      arrow: pill?.querySelector("[aria-hidden='true']")?.textContent ?? null,
      threadLive:
        session.container.querySelector(".ui-transcript")?.getAttribute("aria-live") ??
        null,
      scrollTop: session.scrolled.top,
      insideThread: pill === null ? null : session.thread.contains(pill),
      afterThread:
        pill === null
          ? null
          : (session.thread.compareDocumentPosition(pill) &
              Node.DOCUMENT_POSITION_FOLLOWING) ===
            Node.DOCUMENT_POSITION_FOLLOWING,
      beforeDock:
        pill === null || !(dock instanceof HTMLElement)
          ? null
          : (pill.compareDocumentPosition(dock) &
              Node.DOCUMENT_POSITION_FOLLOWING) ===
            Node.DOCUMENT_POSITION_FOLLOWING,
    }).toEqual({
      text: `${label}↓`,
      label,
      type: "button",
      live: null,
      arrow: "↓",
      threadLive: "polite",
      scrollTop: 0,
      insideThread: false,
      afterThread: true,
      beforeDock: true,
    });
  } finally {
    session.restore();
  }
});

it("scrolls smoothly to the bottom and hides the pill when the new-message pill is tapped", async () => {
  const session = await pendingThread();
  const requested: ScrollToOptions[] = [];
  function scrollTo(options?: ScrollToOptions): void;
  function scrollTo(x: number, y: number): void;
  function scrollTo(options?: ScrollToOptions | number, _y?: number): void {
    if (typeof options === "object" && options !== null) {
      requested.push(options);
    }
  }
  session.thread.scrollTo = scrollTo;
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    const pill = newMessagePill(session.container);
    if (!(pill instanceof HTMLButtonElement)) {
      throw new Error("missing new-message pill");
    }
    const newest = newestReply(session.container);
    await act(async () => {
      pill.click();
    });
    expect(requested).toEqual([
      { top: session.thread.scrollHeight, behavior: "smooth" },
    ]);
    expect(session.scrolled.top).toBe(0);
    expect(newMessagePill(session.container)).toBeNull();
    expect(document.activeElement).toBe(newest);
    expect(newest.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).not.toBe(
      writingField(session.container),
    );
  } finally {
    session.restore();
  }
});

it("hides the new-message pill when the reader scrolls back to the bottom", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).not.toBeNull();
    await act(async () => {
      session.scrolled.top = session.thread.scrollHeight - session.thread.clientHeight;
      session.thread.dispatchEvent(new Event("scroll"));
    });
    const gap =
      session.thread.scrollHeight - session.scrolled.top - session.thread.clientHeight;
    expect(gap).toBeLessThanOrEqual(0);
    expect(newMessagePill(session.container)).toBeNull();
  } finally {
    session.restore();
  }
});

it("follows a taller reply without a pill when the reader is already near the bottom", async () => {
  const session = await pendingThread();
  try {
    Object.defineProperty(session.thread, "scrollHeight", {
      configurable: true,
      get: () =>
        threadLength + session.thread.querySelectorAll(".ui-message-bubble--agent").length * 400,
    });
    session.scrolled.top = session.thread.scrollHeight - session.thread.clientHeight;
    session.thread.dispatchEvent(new Event("scroll"));
    const topBeforeReply = session.scrolled.top;
    await session.release("Voici la suite.");
    expect(session.container.textContent).toContain("Voici la suite.");
    expect(newMessagePill(session.container)).toBeNull();
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
    expect(session.scrolled.top).toBeGreaterThan(topBeforeReply);
  } finally {
    session.restore();
  }
});

it("scrolls instantly when the new-message pill is tapped with reduced motion", async () => {
  const session = await pendingThread();
  const motions: Array<ScrollBehavior | undefined> = [];
  const restoreMotion = stubReducedMotion(true);
  function scrollTo(options?: ScrollToOptions): void;
  function scrollTo(x: number, y: number): void;
  function scrollTo(options?: ScrollToOptions | number, y?: number): void {
    const behavior =
      typeof options === "object" && options !== null ? options.behavior : "auto";
    motions.push(behavior);
    if (behavior === "smooth") {
      return;
    }
    const top =
      typeof options === "object" && options !== null ? (options.top ?? 0) : (y ?? 0);
    session.scrolled.top = top;
    session.thread.dispatchEvent(new Event("scroll"));
  }
  session.thread.scrollTo = scrollTo;
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    const pill = newMessagePill(session.container);
    if (!(pill instanceof HTMLButtonElement)) {
      throw new Error("missing new-message pill");
    }
    const newest = newestReply(session.container);
    await act(async () => {
      pill.click();
    });
    expect(motions).not.toContain("smooth");
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
    expect(newMessagePill(session.container)).toBeNull();
    expect(document.activeElement).toBe(newest);
    expect(newest.getAttribute("tabindex")).toBe("-1");
  } finally {
    restoreMotion();
    session.restore();
  }
});

it("follows an in-flight reply when the keyboard opens without a further scroll", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    session.viewport.height = 420;
    session.viewport.offsetTop = 180;
    await fireViewport(session.viewport);
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
    await session.release("Voici la suite.");
    expect(session.container.textContent).toContain("Voici la suite.");
    expect(newMessagePill(session.container)).toBeNull();
  } finally {
    session.restore();
  }
});

it("hides a visible pill when the keyboard opens over an unread reply", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).not.toBeNull();
    expect(session.scrolled.top).toBe(0);
    session.viewport.height = 420;
    session.viewport.offsetTop = 180;
    await fireViewport(session.viewport);
    const page = session.container.querySelector(".chat-page");
    if (!(page instanceof HTMLElement)) {
      throw new Error("missing chat page");
    }
    expect(page.hasAttribute("data-keyboard-open")).toBe(true);
    expect(newMessagePill(session.container)).toBeNull();
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
  } finally {
    session.restore();
  }
});

it("follows the next reply when a keyboard close lands inside 80px without scrolling", async () => {
  const session = await pendingThread();
  try {
    session.viewport.height = 420;
    session.viewport.offsetTop = 180;
    await fireViewport(session.viewport);
    const closedHeight = 844;
    const parked = threadLength - closedHeight - 40;
    session.scrolled.top = parked;
    session.thread.dispatchEvent(new Event("scroll"));
    session.viewport.height = closedHeight;
    session.viewport.offsetTop = 0;
    await fireViewport(session.viewport);
    const gap =
      session.thread.scrollHeight - session.thread.scrollTop - session.thread.clientHeight;
    expect(gap).toBe(40);
    expect(session.scrolled.top).toBe(parked);
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).toBeNull();
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
  } finally {
    session.restore();
  }
});

it("hides the pill when a keyboard close re-pins a reader 480px up", async () => {
  const session = await pendingThread();
  try {
    session.viewport.height = 420;
    session.viewport.offsetTop = 180;
    await fireViewport(session.viewport);
    const parked = threadLength - session.thread.clientHeight - 480;
    session.scrolled.top = parked;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).not.toBeNull();
    session.viewport.height = 844;
    session.viewport.offsetTop = 0;
    await fireViewport(session.viewport);
    const gap =
      session.thread.scrollHeight - session.thread.scrollTop - session.thread.clientHeight;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(80);
    expect(session.scrolled.top).toBe(parked);
    expect(newMessagePill(session.container)).toBeNull();
  } finally {
    session.restore();
  }
});

it("still shows the pill when a viewport resize leaves the reader outside 80px", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    session.viewport.offsetTop = 12;
    await fireViewport(session.viewport);
    await session.release("Voici la suite.");
    expect(session.scrolled.top).toBe(0);
    expect(newMessagePill(session.container)).not.toBeNull();
  } finally {
    session.restore();
  }
});

it("hides the pill inside the 80px band without moving the thread", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    const parked = threadLength - session.thread.clientHeight - 40;
    await act(async () => {
      session.scrolled.top = parked;
      session.thread.dispatchEvent(new Event("scroll"));
    });
    expect(newMessagePill(session.container)).toBeNull();
    expect(session.scrolled.top).toBe(parked);
  } finally {
    session.restore();
  }
});

it("follows the thread and hides the pill when you send while scrolled up", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).not.toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    await sendComposer(session.container, "Encore");
    expect(newMessagePill(session.container)).toBeNull();
    expect(session.scrolled.top).toBe(
      session.thread.scrollHeight - session.thread.clientHeight,
    );
    expect(session.container.textContent).toContain("Encore");
  } finally {
    session.restore();
  }
});

it("shows the pill when an error reply arrives above the bottom", async () => {
  const session = await pendingThread();
  try {
    session.scrolled.top = 0;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Le service est indisponible.", "error");
    expect(session.scrolled.top).toBe(0);
    expect(session.container.querySelector(".ui-message-bubble--error")?.textContent).toBe(
      "Le service est indisponible.",
    );
    expect(newMessagePill(session.container)?.textContent).toBe(
      "Nouveau message↓",
    );
  } finally {
    session.restore();
  }
});

it.each([false, true])("hides the unread pill when closing (reduced motion: %s)", async (reduced) => {
  stubReducedMotion(reduced);
  const session = await pendingThread();
  try {
    session.scrolled.top = 400;
    session.thread.dispatchEvent(new Event("scroll"));
    await session.release("Voici la suite.");
    expect(newMessagePill(session.container)).not.toBeNull();

    await act(async () => closeLink(session.container).click());
    expect(newMessagePill(session.container)).toBeNull();
    if (!reduced) {
      expect(session.container.querySelector(".chat-column-leave")).not.toBeNull();
      expect(session.container.querySelector(".ui-transcript")?.textContent).toContain("Voici la suite.");
      expect(session.scrolled.top).toBe(400);
      expect(router.replace).not.toHaveBeenCalled();
      await act(async () => endColumnExit(columnOf(session.container)));
    }
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
  } finally {
    session.restore();
  }
});

const threadLength = 2000;

function stubReducedMotion(matches = true): () => void {
  const original = window.matchMedia.bind(window);
  const spy = vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
    const list = original(query);
    Object.defineProperty(list, "matches", {
      configurable: true,
      get() {
        return matches && query === "(prefers-reduced-motion: reduce)";
      },
    });
    return list;
  });
  return () => {
    spy.mockRestore();
  };
}

async function openConversation(view: {
  container: ParentNode;
}, locale: Locale = "fr"): Promise<HTMLAnchorElement> {
  const field = writingField(view.container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  await act(async () => {
    setField(field, "Hello");
  });
  const send = view.container.querySelector(`button[aria-label="${catalogs[locale]["chat.composer.send"]}"]`);
  if (!(send instanceof HTMLButtonElement)) {
    throw new Error("missing send button");
  }
  await act(async () => {
    send.click();
  });
  return closeLink(view.container);
}

function closeLink(container: ParentNode): HTMLAnchorElement {
  const close = container.querySelector(".ui-template-header__back");
  if (!(close instanceof HTMLAnchorElement)) {
    throw new Error("missing close control");
  }
  return close;
}

function composerField(container: ParentNode): HTMLTextAreaElement {
  const field = writingField(container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  return field;
}

function setField(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(field, value);
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

function installDictation(): void {
  class FakeRecognition {
    lang = "";
    interimResults = false;
    continuous = false;
    onresult: ((event: SpeechRecognitionEvent) => void) | null = null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null = null;
    onend: (() => void) | null = null;
    started = false;
    stopped = false;
    start(): void {
      this.started = true;
    }
    stop(): void {
      this.stopped = true;
      this.onend?.();
    }
    abort(): void {
      this.stopped = true;
    }
  }
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  vi.stubGlobal("isSecureContext", true);
}

function dictateButton(container: ParentNode): HTMLButtonElement {
  const { "chat.composer.dictate": dictate, "chat.composer.stopDictation": stop } = catalogs.fr;
  const button = container.querySelector(
    `[aria-label="${dictate}"], [aria-label="${stop}"]`,
  );
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("missing dictation");
  }
  return button;
}

function activateDictationFromKeyboard(button: HTMLButtonElement): void {
  button.focus();
  const keydown = new KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
  });
  button.dispatchEvent(keydown);
  if (keydown.defaultPrevented) {
    return;
  }
  button.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 0,
    }),
  );
}

function pressEnter(field: HTMLTextAreaElement): void {
  field.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    }),
  );
}

function columnOf(container: ParentNode): HTMLElement {
  const column = container.querySelector(".chat-column");
  if (!(column instanceof HTMLElement)) {
    throw new Error("missing column");
  }
  return column;
}

function endColumnExit(column: HTMLElement): void {
  column.dispatchEvent(
    new AnimationEvent("animationend", {
      animationName: "chat-column-out",
      bubbles: true,
    }),
  );
}

function stubReply(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({
        reply: "Je peux vous aider à préparer ça.",
        mocked: true,
        model: "mock",
      }),
    ),
  );
}

type ViewportStub = {
  height: number;
  offsetTop: number;
  scale: number;
  setInnerHeight(value: number): void;
  fire(type: string): void;
  restore(): void;
};

function installViewport(initial: {
  height: number;
  offsetTop: number;
  innerHeight: number;
  scale?: number;
}): ViewportStub {
  const listeners = new Map<string, EventListener[]>();
  const viewport = {
    height: initial.height,
    offsetTop: initial.offsetTop,
    scale: initial.scale ?? 1,
    addEventListener(type: string, listener: EventListener) {
      const current = listeners.get(type) ?? [];
      current.push(listener);
      listeners.set(type, current);
    },
    removeEventListener(type: string, listener: EventListener) {
      const current = listeners.get(type) ?? [];
      listeners.set(
        type,
        current.filter((item) => item !== listener),
      );
    },
  };
  let innerHeight = initial.innerHeight;
  const previousViewport = Object.getOwnPropertyDescriptor(window, "visualViewport");
  const previousInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: viewport,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    get: () => innerHeight,
  });
  return {
    get height() {
      return viewport.height;
    },
    set height(value: number) {
      viewport.height = value;
    },
    get offsetTop() {
      return viewport.offsetTop;
    },
    set offsetTop(value: number) {
      viewport.offsetTop = value;
    },
    get scale() {
      return viewport.scale;
    },
    set scale(value: number) {
      viewport.scale = value;
    },
    setInnerHeight(value: number) {
      innerHeight = value;
    },
    fire(type: string) {
      const event = new Event(type);
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener(event);
      }
    },
    restore() {
      if (previousViewport === undefined) {
        Reflect.deleteProperty(window, "visualViewport");
      } else {
        Object.defineProperty(window, "visualViewport", previousViewport);
      }
      if (previousInnerHeight === undefined) {
        Reflect.deleteProperty(window, "innerHeight");
      } else {
        Object.defineProperty(window, "innerHeight", previousInnerHeight);
      }
    },
  };
}

async function fireViewport(viewport: ViewportStub): Promise<void> {
  await act(async () => {
    viewport.fire("resize");
    viewport.fire("scroll");
  });
  await flushFrame();
}

async function scrolledThread(): Promise<{
  page: HTMLElement;
  thread: HTMLElement;
  scrolled: { top: number };
}> {
  const view = await mount();
  await flushFrame();
  const field = writingField(view.container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  await act(async () => {
    setField(field, "Hello");
  });
  const send = view.container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
  if (!(send instanceof HTMLButtonElement)) {
    throw new Error("missing send button");
  }
  await act(async () => send.click());
  const page = view.container.querySelector(".chat-page");
  const thread = view.container.querySelector(".chat-scroll");
  if (!(page instanceof HTMLElement) || !(thread instanceof HTMLElement)) {
    throw new Error("missing chat shell");
  }
  return { page, thread, scrolled: trackScroll(thread, threadLength) };
}

async function unmount(view: { root: Root }): Promise<void> {
  const index = roots.indexOf(view.root);
  if (index >= 0) {
    roots.splice(index, 1);
  }
  await act(async () => {
    view.root.unmount();
  });
}

function newMessagePill(container: ParentNode): HTMLButtonElement | null {
  const pill = container.querySelector("button.chat-new-message");
  return pill instanceof HTMLButtonElement ? pill : null;
}

function deferFetch(): {
  fetch: typeof fetch;
  resolve: (response: Response) => void;
} {
  let resolve: (response: Response) => void = () => {
    throw new Error("reply released before the request");
  };
  const fetchMock: typeof fetch = () =>
    new Promise((done) => {
      resolve = done;
    });
  return {
    fetch: fetchMock,
    resolve(response: Response) {
      resolve(response);
    },
  };
}

async function pendingThread(locale: Locale = "fr"): Promise<{
  container: HTMLDivElement;
  thread: HTMLElement;
  scrolled: { top: number };
  viewport: ViewportStub;
  release: (reply: string, kind?: "agent" | "error") => Promise<void>;
  restore: () => void;
}> {
  const pending = deferFetch();
  vi.stubGlobal("fetch", pending.fetch);
  const viewport = installViewport({ height: 844, offsetTop: 0, innerHeight: 844 });
  try {
    const view = await mount(createElement(LocaleProvider, {
      locale,
      children: createElement(ChatPage, { mode: "conversation" }),
    }));
    await flushFrame();
    const field = writingField(view.container);
    if (!(field instanceof HTMLTextAreaElement)) {
      throw new Error("missing composer");
    }
    await act(async () => {
      setField(field, "Hello");
    });
    const send = view.container.querySelector(`button[aria-label="${catalogs[locale]["chat.composer.send"]}"]`);
    if (!(send instanceof HTMLButtonElement)) {
      throw new Error("missing send button");
    }
    await act(async () => send.click());
    const thread = view.container.querySelector(".chat-scroll");
    if (!(thread instanceof HTMLElement)) {
      throw new Error("missing thread");
    }
    return {
      container: view.container,
      thread,
      scrolled: trackScroll(thread, threadLength),
      viewport,
      release: async (reply: string, kind: "agent" | "error" = "agent") => {
        await act(async () => {
          if (kind === "error") {
            pending.resolve(
              new Response(JSON.stringify({ error: reply }), {
                status: 500,
                headers: { "content-type": "application/json" },
              }),
            );
            return;
          }
          pending.resolve(Response.json({ reply, mocked: true, model: "mock" }));
        });
      },
      restore: () => {
        viewport.restore();
      },
    };
  } catch (error) {
    viewport.restore();
    throw error;
  }
}

function newestReply(container: ParentNode): HTMLElement {
  const newest = container.querySelector(".ui-transcript > li:last-child");
  if (!(newest instanceof HTMLElement)) {
    throw new Error("missing newest reply");
  }
  return newest;
}

async function sendComposer(container: ParentNode, text: string): Promise<void> {
  const field = writingField(container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, text);
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
  const send = container.querySelector(`button[aria-label="${catalogs.fr["chat.composer.send"]}"]`);
  if (!(send instanceof HTMLButtonElement)) {
    throw new Error("missing send");
  }
  await act(async () => {
    send.click();
  });
}

function trackScroll(thread: HTMLElement, height: number): { top: number } {
  const scrolled = { top: 0 };
  const page = thread.closest(".chat-page");
  const clientHeight = (): number => {
    if (!(page instanceof HTMLElement)) {
      return 0;
    }
    const inline = Number.parseFloat(page.style.height);
    return Number.isFinite(inline) ? inline : 0;
  };
  const clamp = (value: number): number => {
    const max = Math.max(0, thread.scrollHeight - clientHeight());
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.min(Math.max(0, value), max);
  };
  Object.defineProperty(thread, "scrollHeight", {
    configurable: true,
    get: () => height,
  });
  Object.defineProperty(thread, "clientHeight", {
    configurable: true,
    get: clientHeight,
  });
  Object.defineProperty(thread, "scrollTop", {
    configurable: true,
    get: () => clamp(scrolled.top),
    set: (value: number) => {
      scrolled.top = clamp(value);
    },
  });
  return scrolled;
}

function filledImageBox(
  frame: CSSStyleDeclaration,
  photo: CSSStyleDeclaration,
): { readonly width: number; readonly height: number } {
  if (photo.width !== "100%" || photo.height !== "100%") {
    throw new Error(
      `avatar image does not fill the frame: ${photo.width} ${photo.height}`,
    );
  }
  const margin = [
    photo.marginTop,
    photo.marginRight,
    photo.marginBottom,
    photo.marginLeft,
  ];
  if (margin.some((value) => side(value) !== 0)) {
    throw new Error("avatar image has margin");
  }
  return {
    width:
      side(frame.width) -
      side(frame.paddingLeft) -
      side(frame.paddingRight) -
      side(frame.borderLeftWidth) -
      side(frame.borderRightWidth),
    height:
      side(frame.height) -
      side(frame.paddingTop) -
      side(frame.paddingBottom) -
      side(frame.borderTopWidth) -
      side(frame.borderBottomWidth),
  };
}

function side(value: string): number {
  if (value.trim() === "") {
    return 0;
  }
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`not a length: ${value}`);
  }
  return parsed;
}

function clear(color: string): boolean {
  if (color.trim() === "transparent") {
    return true;
  }
  const match =
    /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)$/.exec(color.trim());
  return match !== null && Number(match[1]) === 0;
}

function channels(color: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex !== null) {
    const value = hex[1] ?? "";
    return rgb(
      Number.parseInt(value.slice(0, 2), 16),
      Number.parseInt(value.slice(2, 4), 16),
      Number.parseInt(value.slice(4, 6), 16),
    );
  }
  const match =
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*[\d.]+)?\s*\)$/.exec(
      color.trim(),
    );
  if (match === null) {
    return color;
  }
  return rgb(Number(match[1]), Number(match[2]), Number(match[3]));
}

function rgb(red: number, green: number, blue: number): string {
  return `rgb(${red}, ${green}, ${blue})`;
}

async function flushFrame(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

async function mount(
  node: ReturnType<typeof createElement> = createElement(ChatPage, { mode: "conversation" }),
): Promise<{ container: HTMLDivElement; root: Root }> {
  const view = createMount();
  await act(async () => {
    view.root.render(node);
  });
  return view;
}

function createMount(): { container: HTMLDivElement; root: Root } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  return { container, root };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {
    throw new Error("deferred resolve was called before setup");
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const roots: Root[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
});
