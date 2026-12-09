// @vitest-environment happy-dom

import { within } from "@testing-library/dom";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoPractitioners } from "../../chat/demo-practitioners";
import { demoStepDwellMs } from "../../chat/demo-search";
import { catalogs, LocaleProvider, locales, type Locale } from "../../i18n";
import { call15Now, call3114Now } from "../api/chat/emergency-templates.js";
import { writingField } from "./test-writing.js";
import ChatPage from "./chat-page.js";
import { runPractitionerSearch, type DirectoryResult } from "./search-practitioners";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: replaceRoute }) }));
vi.mock("./search-practitioners", { spy: true });

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const fallbackReply = "I couldn’t answer. Please try again.";
const roots: Root[] = [];
const replaceRoute = vi.fn();

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  replaceRoute.mockClear();
  vi.mocked(runPractitionerSearch).mockReset();
  vi.restoreAllMocks();
});

function setField(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(field, value);
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

async function renderPage(locale?: "fr" | "en"): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    const page = createElement(ChatPage, { mode: "conversation" });
    root.render(locale === undefined ? page : createElement(LocaleProvider, { locale, children: page }));
  });
  return container;
}

function fieldIn(container: ParentNode): HTMLTextAreaElement {
  const field = writingField(container);
  if (!(field instanceof HTMLTextAreaElement)) {
    throw new Error("missing composer");
  }
  return field;
}

function sendButton(container: ParentNode, locale: Locale = "fr"): HTMLButtonElement {
  const button = container.querySelector(`button[aria-label="${catalogs[locale]["chat.composer.send"]}"]`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("missing send button");
  }
  return button;
}

async function sendForReply(body: unknown, status: number, locale?: "fr" | "en"): Promise<HTMLDivElement> {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json(body, { status })));
  const container = await renderPage(locale);
  await act(async () => {
    setField(fieldIn(container), "Hello");
  });
  await act(async () => {
    sendButton(container, locale).click();
  });
  return container;
}

async function sendForDirectory(result: DirectoryResult, locale: Locale): Promise<HTMLDivElement> {
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce(result);
  return sendForReply({ directory: { specialty: "médecin généraliste", postalCode: "75011" } }, 200, locale);
}

const directory = { specialty: "médecin généraliste", postalCode: "75011" };
const demoSearch = {
  slot: { startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" },
  window: { startsAt: "2026-12-03T09:00:00+01:00", endsAt: "2026-12-03T12:00:00+01:00" },
};
const demoResult = { kind: "found", practitioners: demoPractitioners.slice(0, 2), demo: true } as const;
const emergencyNumber = /\b(?:15|3114|112)\b/;

async function advanceDemo(ms = demoStepDwellMs) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
}

function expectCallActions(container: ParentNode, row: string, numbers: readonly string[]) {
  const links = [...container.querySelectorAll('a[href^="tel:"]')];
  expect(links.map((link) => ({
    href: link.getAttribute("href"),
    label: link.textContent,
    inBubble: link.closest(row) !== null,
  }))).toEqual(numbers.map((number) => ({
    href: `tel:${number}`,
    label: `Call ${number}`,
    inBubble: true,
  })));
}

it.each([
  { numbers: [] },
  { numbers: ["15"] },
  { numbers: ["3114"] },
  { numbers: ["15", "3114"] },
  { numbers: ["3114", "15"] },
])("renders the 200 reply with call actions in order for $numbers", async ({ numbers }) => {
  const reply = "Voici ma réponse.";
  const calls = numbers.length ? numbers.map((number) => ({ type: "call", number })) : undefined;
  const container = await sendForReply({ reply, mocked: true, model: "mock", calls }, 200);

  expect(container.querySelector(".ui-chat-agent-text")?.textContent).toBe(reply);
  expectCallActions(container, ".ui-transcript__row--agent", numbers);
});

it.each([
  { name: "a valid call", calls: [{ type: "call", number: "15" }], expected: ["15"] },
  {
    name: "15 followed by 3114",
    calls: [{ type: "call", number: "15" }, { type: "call", number: "3114" }],
    expected: ["15", "3114"],
  },
  {
    name: "3114 followed by 15",
    calls: [{ type: "call", number: "3114" }, { type: "call", number: "15" }],
    expected: ["3114", "15"],
  },
  { name: "no calls", calls: undefined, expected: [] },
  { name: "an invalid call", calls: [{ type: "call", number: "112" }], expected: [] },
])("preserves the 502 error text with $name", async ({ calls, expected }) => {
  const error = "La réponse est indisponible.";
  const container = await sendForReply({ error, calls }, 502);

  expect(container.querySelector('[role="alert"]')?.textContent).toBe(error);
  expectCallActions(container, ".ui-transcript__row--error", expected);
  const row = container.querySelector(".ui-transcript__row--error .ui-transcript__body");
  expect([...(row?.children ?? [])].map((child) => child.getAttribute("role") ?? child.className)).toEqual(
    expected.length === 0 ? ["alert"] : ["alert", "chat-emergency-calls"],
  );
});

it.each(locales)("preserves the exact emergency copy, links and order in %s", async (locale) => {
  const error = `${call3114Now} ${call15Now}`;
  const calls = [{ type: "call", number: "3114" }, { type: "call", number: "15" }];
  const container = await sendForReply({ error, calls }, 502, locale);

  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Thank you for telling me, it matters. You don't have to go through this alone. You can call 3114, it's free, 24/7, and someone will listen. I'm here too. " +
    "What you're describing could be serious, and I'd rather we take no risks. Call 15 now, they're there for this, day and night. I'm staying with you.",
  );
  expectCallActions(container, ".ui-transcript__row--error", ["3114", "15"]);
  const actions = container.querySelector(".chat-emergency-calls");
  expect(actions?.textContent).toBe("Call 3114Call 15");
  expect([...(actions?.children ?? [])].map((link) => [
    link.tagName, link.textContent, link.getAttribute("href"),
  ])).toEqual([
    ["A", "Call 3114", "tel:3114"],
    ["A", "Call 15", "tel:15"],
  ]);
  const body = container.querySelector(".ui-transcript__row--error .ui-transcript__body");
  expect([...(body?.children ?? [])].map((child) => child.getAttribute("role") ?? child.className)).toEqual([
    "alert",
    "chat-emergency-calls",
  ]);
});

it.each(locales)("preserves the exact disclaimer in %s", async (locale) => {
  const container = await renderPage(locale);
  expect(container.querySelector(".chat-disclaimer")?.textContent).toBe(
    "Steve is not a doctor and does not diagnose.",
  );
});

it.each(locales)("sends the %s locale in the chat request body", async (locale) => {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ reply: "Ok" }));
  vi.stubGlobal("fetch", fetchMock);
  const container = await renderPage(locale);
  await act(async () => {
    setField(fieldIn(container), "Hello");
  });
  await act(async () => {
    sendButton(container, locale).click();
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const init = fetchMock.mock.calls[0]?.[1];
  expect(JSON.parse(String(init?.body))).toEqual({
    messages: [{ role: "user", content: "Hello" }],
    locale,
  });
});

it("preserves the 500 error text and hides valid call actions", async () => {
  const error = "La réponse est indisponible.";
  const calls = [{ type: "call", number: "15" }];
  const container = await sendForReply({ error, calls }, 500);

  expect(container.querySelector('[role="alert"]')?.textContent).toBe(error);
  expectCallActions(container, ".ui-transcript__row--error", []);
});

it.each([
  { locale: "fr", label: "Steve écrit…" },
  { locale: "en", label: "Steve is typing" },
] as const)("shows the typing indicator in $locale for a plain reply and attaches no trace", async ({ locale, label }) => {
  const pending: Array<(value: Response | PromiseLike<Response>) => void> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    ),
  );
  const container = await renderPage(locale);

  await act(async () => {
    setField(fieldIn(container), "Hello");
  });
  act(() => {
    sendButton(container, locale).click();
  });

  const typing = container.querySelector(".ui-chat-typing[role='status']");
  expect(typing?.getAttribute("aria-label")).toBe(label);
  expect(typing?.getAttribute("aria-live")).toBe("polite");
  expect(typing?.querySelectorAll(".ui-chat-dot")).toHaveLength(3);
  expect(container.querySelector(".ui-thinking-trace")).toBeNull();

  const finish = pending[0];
  if (finish === undefined) {
    throw new Error("missing release");
  }
  const reply = Response.json({ reply: "D'accord.", mocked: true, model: "mock" });
  reply.headers.set("x-steve-triage", "consult");
  await act(async () => {
    finish(reply);
  });

  expect(container.querySelector(".ui-chat-typing")).toBeNull();
  expect(container.textContent).toContain("D'accord.");
  expect(container.querySelector(".ui-thinking-trace__summary")).toBeNull();
});

it("traces a practitioner search live, then folds it above the result", async () => {
  const reply = Response.json({ directory: { specialty: "médecin généraliste", postalCode: "75011" } });
  reply.headers.set("x-steve-triage", "consult");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => reply));
  const container = await renderPage("en");
  await act(async () => {
    setField(fieldIn(container), "Je cherche un généraliste près de 75011");
  });
  await act(async () => {
    sendButton(container, "en").click();
  });
  for (let tries = 0; tries < 20 && container.querySelector(".ui-thinking-trace__summary") === null; tries += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  const summary = container.querySelector(".ui-thinking-trace__summary");
  if (!(summary instanceof HTMLButtonElement)) {
    throw new Error("missing trace summary");
  }
  expect(container.querySelector('[aria-label="Steve is thinking"]')).toBeNull();
  expect(summary.getAttribute("aria-expanded")).toBe("false");
  expect(summary.textContent).toMatch(/^Thought for \d+ s · 4 steps$/);
  await act(async () => summary.click());
  expect(
    [...container.querySelectorAll(".ui-thinking-trace__step-title")].map((step) => step.textContent),
  ).toEqual([
    "Reading your request",
    "Checking for an emergency",
    "Searching: médecin généraliste near 75011",
    "Preparing my answer",
  ]);
  expect(container.textContent).toContain("No emergency sign spotted");
});

describe.each(locales)("practitioner search in %s", (locale) => {
  const catalog = catalogs[locale];

  it.each([
    { name: "no practitioners", count: 0, key: "chat.directory.none" },
    { name: "one practitioner", count: 1, key: "chat.directory.one" },
    { name: "two practitioners", count: 2, key: "chat.directory.many" },
    { name: "a failed search", count: null, key: "chat.directory.unavailable" },
  ] as const)("shows the directory reply for $name", async ({ count, key }) => {
    const container = await sendForDirectory(
      count === null
        ? { kind: "failed" }
        : { kind: "found", practitioners: demoPractitioners.slice(0, count), demo: true },
      locale,
    );

    const expected = count === null ? catalog[key] : catalog[key].replace("{count}", String(count));
    expect(container.querySelector(".ui-message-bubble--agent")?.textContent).toBe(expected);
  });

  it("shows the refine placeholder after clicking the refine button", async () => {
    const container = await sendForDirectory(
      { kind: "found", practitioners: demoPractitioners.slice(0, 1), demo: true },
      locale,
    );
    const placeholder = catalog["chat.directory.refinePlaceholder"];
    expect(fieldIn(container).placeholder).not.toBe(placeholder);

    await act(async () => buttonWithText(container, catalog["chat.directory.refine"]).click());

    expect(fieldIn(container).placeholder).toBe(placeholder);
  });
});

it.each([
  {
    locale: "fr", read: "Lecture de votre demande", search: "Recherche : médecin généraliste près de 75011 (en cours)",
    summary: "J’ai trouvé 2 praticiens pour ces critères.", results: "Résultats de la recherche", title: "Créneau proposé",
    when: "jeudi 3 décembre · 10:00 – 10:30", who: "avec Camille Lunéval", action: "Prendre rendez-vous",
    badge: "Mode démo : réponses simulées",
  },
  {
    locale: "en", read: "Reading your request", search: "Searching: médecin généraliste near 75011 (in progress)",
    summary: "I found 2 practitioners for these criteria.", results: "Search results", title: "Proposed slot",
    when: "Thursday 3 December · 10:00 – 10:30", who: "with Camille Lunéval", action: "Book an appointment",
    badge: "Demo mode: simulated replies",
  },
] as const)("shows the scripted trace, summary, results and first practitioner's slot in $locale", async (copy) => {
  vi.useFakeTimers();
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce(demoResult);
  const container = await sendForReply({ directory, demoSearch }, 200, copy.locale);
  const page = within(container);
  const trace = page.getByRole("status", { name: catalogs[copy.locale]["chat.trace.status"] });
  const stepTitles = () => [...trace.querySelectorAll(".ui-thinking-trace__step-title")].map((step) => step.textContent);

  expect(container.querySelector(".ui-chat-badge")?.textContent).toBe(copy.badge);
  expect(stepTitles()).toEqual([copy.read]);
  expect(trace.textContent).not.toMatch(emergencyNumber);
  await advanceDemo(demoStepDwellMs - 1);
  expect(stepTitles()).toEqual([copy.read]);
  expect(runPractitionerSearch).not.toHaveBeenCalled();

  await advanceDemo(1);
  expect(stepTitles()).toEqual([copy.read, copy.search]);
  expect(trace.textContent).not.toMatch(emergencyNumber);
  expect(runPractitionerSearch).toHaveBeenCalledExactlyOnceWith(directory);
  await advanceDemo(demoStepDwellMs - 1);
  expect(stepTitles()).toEqual([copy.read, copy.search]);
  expect(page.queryByText(copy.summary)).toBeNull();
  expect(page.queryByRole("region", { name: copy.results })).toBeNull();
  expect(page.queryByRole("region", { name: copy.title })).toBeNull();

  await advanceDemo(1);
  expect(container.contains(trace)).toBe(false);
  const summary = page.getByText(copy.summary);
  const results = page.getByRole("region", { name: copy.results });
  const slot = page.getByRole("region", { name: copy.title });
  expect(summary.nextElementSibling).toBe(results);
  expect(results.nextElementSibling).toBe(slot);
  expect(within(slot).getByText(copy.when)).toBeDefined();
  expect(within(slot).getByText(copy.who)).toBeDefined();
  expect(within(results).getByText("Noé Brumelac")).toBeDefined();
  const action = within(slot).getByRole("link", { name: copy.action });
  const firstResult = within(results).getByText("Camille Lunéval").closest("details");
  expect(action.getAttribute("href")).toBe("/booking?practitioner=10000000001");
  expect(action.getAttribute("href")).toBe(firstResult?.querySelector("a")?.getAttribute("href"));
  expect(container.textContent).not.toMatch(emergencyNumber);
});

it.each([
  ["a plain response", { directory }],
  ["a malformed slot", { directory, demoSearch: { ...demoSearch, slot: { ...demoSearch.slot, endsAt: 10 } } }],
])("shows results immediately and leaves the badge clear for %s", async (_scenario, payload) => {
  vi.useFakeTimers();
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce(demoResult);
  const container = await sendForReply(payload, 200);
  const page = within(container);

  expect(page.getByText("J’ai trouvé 2 praticiens pour ces critères.")).toBeDefined();
  expect(page.getByRole("region", { name: "Résultats de la recherche" })).toBeDefined();
  expect(page.queryByRole("region", { name: "Créneau proposé" })).toBeNull();
  expect(container.querySelector(".ui-chat-badge")).toBeNull();
});

it("keeps the scripted summary and widget without a slot when there are no practitioners", async () => {
  vi.useFakeTimers();
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce({ kind: "found", practitioners: [], demo: true });
  const container = await sendForReply({ directory, demoSearch }, 200);
  await advanceDemo();
  await advanceDemo();

  const page = within(container);
  expect(page.getByText("Je n’ai trouvé aucun praticien pour ces critères.")).toBeDefined();
  expect(page.getByRole("region", { name: "Résultats de la recherche" })).toBeDefined();
  expect(page.queryByRole("region", { name: "Créneau proposé" })).toBeNull();
});

it.each(["read", "search"] as const)("drops the late result when leaving during the %s dwell", async (step) => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce(demoResult);
  const container = await sendForReply({ directory, demoSearch }, 200);
  if (step === "search") await advanceDemo();

  const page = within(container);
  const close = page.getByRole("link", { name: catalogs.fr["common.close"] });
  await act(async () => close.click());
  expect(replaceRoute).toHaveBeenCalledExactlyOnceWith("/");
  await advanceDemo(demoStepDwellMs * 2);

  expect(runPractitionerSearch).toHaveBeenCalledTimes(step === "search" ? 1 : 0);
  expect(page.queryByText("J’ai trouvé 2 praticiens pour ces critères.")).toBeNull();
  expect(page.queryByRole("region", { name: "Résultats de la recherche" })).toBeNull();
  expect(page.queryByRole("region", { name: "Créneau proposé" })).toBeNull();
});

it("does not start the scripted search after unmounting during the read dwell", async () => {
  vi.useFakeTimers();
  vi.mocked(runPractitionerSearch).mockResolvedValueOnce(demoResult);
  const container = await sendForReply({ directory, demoSearch }, 200, "en");
  const trace = within(container).getByRole("status", { name: catalogs.en["chat.trace.status"] });
  expect(trace.textContent).toContain("Reading your request");
  expect(runPractitionerSearch).not.toHaveBeenCalled();

  const root = roots.pop();
  if (root === undefined) throw new Error("missing page root");
  await act(async () => root.unmount());
  await advanceDemo(demoStepDwellMs * 2);

  expect(runPractitionerSearch).not.toHaveBeenCalled();
});

it("disables send while the chat request is in flight", async () => {
  const pending: Array<(value: Response | PromiseLike<Response>) => void> = [];
  const fetchMock = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) => {
        pending.push(resolve);
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const container = await renderPage();

  await act(async () => {
    setField(fieldIn(container), "Hello");
  });
  act(() => {
    sendButton(container).click();
  });
  await act(async () => {
    setField(fieldIn(container), "Encore");
  });

  const button = sendButton(container);
  expect(button.disabled).toBe(true);
  await act(async () => {
    button.click();
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const finish = pending[0];
  if (finish === undefined) {
    throw new Error("missing release");
  }
  await act(async () => {
    finish(Response.json({ reply: "D'accord.", mocked: true, model: "mock" }));
  });
});

it("focuses the composer when a conversation opens", async () => {
  const container = await renderPage();
  expect(container.querySelector(".ui-transcript")).toBeNull();
  const field = fieldIn(container);
  expect(document.activeElement).toBe(field);
});

it("keeps the composer focused after the first send", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ reply: "D'accord.", mocked: true, model: "mock" }),
    ),
  );
  const container = await renderPage();
  const field = fieldIn(container);
  field.focus();
  expect(document.activeElement).toBe(field);

  await act(async () => {
    setField(field, "Hello");
  });
  await act(async () => {
    sendButton(container).click();
  });

  expect(document.activeElement).toBe(fieldIn(container));
});

it("shows the error and accepts another send when the chat fetch times out", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const fetchMock = vi.fn<typeof fetch>(async () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  });
  vi.stubGlobal("fetch", fetchMock);
  const container = await renderPage();
  const field = fieldIn(container);

  await act(async () => {
    setField(field, "Hello");
  });
  await act(async () => {
    sendButton(container).click();
  });

  expect(timeout).toHaveBeenCalledWith(35_000);
  expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(timeout.mock.results[0]?.value);
  expect(container.textContent).toContain(fallbackReply);

  await act(async () => {
    setField(fieldIn(container), "Encore");
  });
  await act(async () => {
    sendButton(container).click();
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("keeps the transcript after finishing and clears it for the next conversation", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const container = await sendForReply(
    { reply: "Voici ma réponse.", mocked: true, model: "mock" },
    200,
    "en",
  );

  const finish = container.querySelector("header .ui-chat-finish");
  if (!(finish instanceof HTMLButtonElement)) {
    throw new Error("Missing finish action in the chat header");
  }
  expect(container.querySelector(".chat-dock .ui-chat-finish")).toBeNull();

  await act(async () => finish.click());

  expect(container.querySelector(".ui-transcript")?.textContent).toContain("Voici ma réponse.");
  expect(container.querySelector("textarea")).toBeNull();
  expect(container.querySelector("h2")?.textContent).toBe("Conversation ended");
  const restart = buttonWithText(container, "New conversation");
  expect(document.activeElement).toBe(restart);

  await act(async () => restart.click());

  expect(container.querySelector(".ui-transcript")).toBeNull();
  expect(fieldIn(container).value).toBe("");
  expect(document.activeElement).toBe(fieldIn(container));
});

function buttonWithText(container: ParentNode, text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll("button")].find((item) => item.textContent === text);
  if (button === undefined) {
    throw new Error(`Missing button: ${text}`);
  }
  return button;
}
