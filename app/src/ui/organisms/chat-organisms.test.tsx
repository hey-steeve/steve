// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { designTokens } from "@steve/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CallBar, CallPanel, Composer, DirectoryResults, ProposedSlot, ThinkingTrace, Transcript } from "./index";

afterEach(cleanup);

it("shows the proposed slot, practitioner and booking action in a named section", () => {
  render(<ProposedSlot
    label="Créneau proposé"
    when="jeudi 3 décembre · 10:00 – 10:30"
    who="avec Camille Lunéval"
    action={<a href="/booking?practitioner=demo">Prendre rendez-vous</a>}
  />);

  const section = screen.getByRole("region", { name: "Créneau proposé" });
  expect([...section.children].map((element) => element.textContent)).toEqual([
    "Créneau proposé", "jeudi 3 décembre · 10:00 – 10:30", "avec Camille Lunéval", "Prendre rendez-vous",
  ]);
  expect(within(section).getByRole("link", { name: "Prendre rendez-vous" }).getAttribute("href"))
    .toBe("/booking?practitioner=demo");
});

describe("Transcript", () => {
  it("keeps the message roles and order in one polite list with focusable replies", () => {
    const messages = [
      { id: "last", role: "user", text: "  Hello  " },
      { id: "first", role: "agent", text: "Hi there" },
      { id: "middle", role: "error", text: "Unable to load the attachment" },
    ] as const;
    const { container } = render(<Transcript messages={messages} label="  Conversation  " />);
    const list = screen.getByRole("list", { name: "Conversation" });
    expect(list.tagName).toBe("OL");
    expect(list.getAttribute("aria-live")).toBe("polite");
    expect(Array.from(container.querySelectorAll("[aria-live]"))).toEqual([list]);

    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(messages.map(({ text }) => text.trim()));
    for (const { role, text } of messages) {
      expect(within(list).getByText(text.trim()).classList.contains(`ui-message-bubble--${role}`)).toBe(true);
    }

    const [user, agent, error] = rows;
    expect(user?.hasAttribute("tabindex")).toBe(false);
    expect(agent?.getAttribute("tabindex")).toBe("-1");
    expect(error?.getAttribute("tabindex")).toBe("-1");
    agent?.focus();
    expect(document.activeElement).toBe(agent);
  });

  it("omits blank text and labels and preserves a footer-only row", () => {
    const blank = " \t\n ";
    render(<Transcript label={blank} messages={[
      { id: "blank", role: "user", text: blank },
      { id: "footer", role: "agent", text: blank, footer: <strong>Source details</strong> },
      { id: "zero", role: "agent", text: blank, footer: 0 },
      { id: "absent", role: "agent", text: blank, footer: false },
    ]} />);

    const list = screen.getByRole("list");
    expect(list.hasAttribute("aria-label")).toBe(false);
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Source details", "0"]);
    expect(rows[0]?.children.length).toBe(1);
    expect(rows[0]?.firstElementChild).toBe(within(list).getByText("Source details"));
    expect(rows[1]?.children.length).toBe(0);
  });

  it("leads agent rows and trails user rows with the avatar, header above the bubble", () => {
    render(<Transcript messages={[
      { id: "a", role: "agent", text: "Hi", avatar: <i data-testid="av-a" />, header: <b>Head</b> },
      { id: "u", role: "user", text: "Yo", avatar: <i data-testid="av-u" /> },
    ]} />);
    const [agent, user] = screen.getAllByRole("listitem");
    expect(agent?.classList.contains("ui-transcript__row--avatar")).toBe(true);
    expect(agent?.firstElementChild).toBe(screen.getByTestId("av-a"));
    const agentBody = agent?.querySelector(".ui-transcript__body");
    expect(Array.from(agentBody?.children ?? []).map((child) => child.textContent)).toEqual(["Head", "Hi"]);
    expect(user?.lastElementChild).toBe(screen.getByTestId("av-u"));
  });

  it("renders a rich body in a div, keeps role alert on errors and marks urgent bubbles", () => {
    render(<Transcript messages={[
      { id: "r", role: "agent", text: "plain", body: <em>rich</em>, urgent: true, footer: <a href="tel:15">Call 15</a> },
      { id: "e", role: "error", text: "Failed", footer: <a href="tel:3114">Call 3114</a> },
    ]} />);
    const rich = screen.getByText("rich").parentElement;
    expect(rich?.tagName).toBe("DIV");
    expect(rich?.classList.contains("ui-message-bubble--rich")).toBe(true);
    expect(rich?.classList.contains("ui-message-bubble--urgent")).toBe(true);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Failed");
    expect(alert.nextElementSibling?.getAttribute("href")).toBe("tel:3114");
  });

  it("marks the pending bubble busy until the message is complete", () => {
    const message = { id: "partial", role: "agent", text: "Checking…" } as const;
    const { rerender } = render(<Transcript messages={[{ ...message, pending: true }]} />);
    expect(within(screen.getByRole("listitem")).getByText(message.text).getAttribute("aria-busy")).toBe("true");
    rerender(<Transcript messages={[{ ...message, pending: false }]} />);
    expect(within(screen.getByRole("listitem")).getByText(message.text).hasAttribute("aria-busy")).toBe(false);
  });
});

const composerProps = {
  variant: "thread", value: "", placeholder: "  Write a message  ", label: "  Message  ",
  action: { kind: "send", label: "  Send  " },
} as const;

function renderComposer(overrides: Partial<ComponentProps<typeof Composer>> = {}) {
  const onChange = vi.fn<(value: string) => void>();
  const onSubmit = vi.fn();
  const onAction = vi.fn();
  render(<Composer {...composerProps} onChange={onChange} onSubmit={onSubmit} onAction={onAction} {...overrides} />);
  return { onChange, onSubmit, onAction };
}

describe("Composer", () => {
  it("disables only the action with actionDisabled and exposes the textarea through fieldRef", () => {
    const fieldRef = createRef<HTMLTextAreaElement>();
    renderComposer({ actionDisabled: true, fieldRef });
    expect(fieldRef.current).toBe(screen.getByRole("textbox"));
    expect(fieldRef.current?.disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true);
  });

  it("submits on Enter and prevents the default newline", () => {
    const { onSubmit, onAction } = renderComposer();
    const field = screen.getByRole("textbox", { name: "Message" });
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it.each([
    ["Shift+Enter", { shiftKey: true }],
    ["Enter during text composition", { isComposing: true }],
  ])("lets %s through without submitting", (_name, modifiers) => {
    const { onSubmit } = renderComposer();
    expect(fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Enter", ...modifiers })).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("passes the changed value and renders the caller's text and length limit", () => {
    const { onChange } = renderComposer({ value: "Hello", maxLength: 80 });
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    expect(field.value).toBe("Hello");
    expect(field.getAttribute("rows")).toBe("1");
    expect(field.getAttribute("maxlength")).toBe("80");
    expect(field.placeholder).toBe("Write a message");
    expect(field.getAttribute("aria-label")).toBe("Message");
    fireEvent.change(field, { target: { value: "Hello again" } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("Hello again");
  });

  it.each(["home", "thread"] as const)("keeps the %s controls outside the field wrapper", (variant) => {
    renderComposer({ variant, attach: { label: "  Add attachment  " } });
    const field = screen.getByRole("textbox", { name: "Message" }).parentElement;
    const send = screen.getByRole("button", { name: "Send" });
    const attach = screen.queryByRole<HTMLButtonElement>("button", { name: "Add attachment" });
    expect(field?.classList.contains("ui-composer__field")).toBe(true);
    expect(send.parentElement).toBe(field?.parentElement);
    if (variant === "thread") {
      expect(attach?.disabled).toBe(true);
      expect(attach?.parentElement).toBe(field?.parentElement);
      expect(Array.from(field?.parentElement?.children ?? [])).toEqual([attach, field, send]);
    } else {
      expect(attach).toBeNull();
      expect(Array.from(field?.parentElement?.children ?? [])).toEqual([field, send]);
    }
  });

  it("omits attach in the thread without a supplied control and submits on Send", () => {
    const { onSubmit, onAction } = renderComposer();
    const send = screen.getByRole("button", { name: "Send" });
    expect(screen.getAllByRole("button")).toEqual([send]);
    expect(send.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("omits blank field and button attributes", () => {
    const blank = " \t\n ";
    renderComposer({ label: blank, placeholder: blank, attach: { label: blank }, action: { kind: "send", label: blank } });
    const field = screen.getByRole("textbox");
    expect(field.hasAttribute("placeholder")).toBe(false);
    expect(field.hasAttribute("aria-label")).toBe(false);
    for (const button of screen.getAllByRole("button")) expect(button.hasAttribute("aria-label")).toBe(false);
  });

  it.each([
    [true, true],
    [false, true],
    [false, false],
  ])("dispatches dictation with listening=%s and supported=%s to the caller", (listening, supported) => {
    const { onSubmit, onAction } = renderComposer({ action: { kind: "dictate", label: "Dictate", listening, supported } });
    fireEvent.click(screen.getByRole("button", { name: "Dictate", pressed: listening }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("disables writing and the action while pending", () => {
    const { onSubmit } = renderComposer({ disabled: true });
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
    expect(field.disabled).toBe(true);
    expect(send.disabled).toBe(true);
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.click(send);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  const css = readFileSync(join(process.cwd(), "app/src/ui/organisms/organisms.css"), "utf8");

  it("uses the large radius token on the bordered field", () => {
    expect(css).toMatch(/^\.ui-composer__field\s*\{[^}]*\bborder-radius:\s*var\(--radius-lg\);/m);
    expect(designTokens.radius.lg).toBe("16px");
  });

  it("sets the textarea to 16px through the type scale", () => {
    expect(css).toMatch(/^\.ui-composer textarea\s*\{[^}]*\bfont-size:\s*var\(--type-scale-size-card-heading\);/m);
    expect(designTokens.typeScale.size.cardHeading).toBe("16px");
  });

  it("moves the border from the home field to its frame", () => {
    expect(css).toMatch(/^\.ui-composer__field\s*\{[^}]*\bborder:\s*calc\(var\(--space-scale-xs\) \/ 4\) solid var\(--color-border\);/m);
    expect(css).toMatch(/^\.ui-composer--home\s*\{[^}]*\bborder:\s*calc\(var\(--space-scale-xs\) \/ 4\) solid var\(--color-border\);/m);
    expect(css).toMatch(/^\.ui-composer--home \.ui-composer__field\s*\{[^}]*\bborder:\s*0;/m);
  });
});

const barProps = {
  groupLabel: "  Voice controls  ", title: "  Steve  ", subtitle: "  Listening  ",
  live: true, muted: false, transcriptShown: false,
  labels: { mute: "  Mute mic  ", transcript: "  Show transcript  ", end: "  Hang up  " },
  titles: { mute: "  Mute audio  ", transcript: "  Read transcript  ", end: "  End voice session  " },
} as const;

function renderBar(overrides: Partial<ComponentProps<typeof CallBar>> = {}) {
  const callbacks = { onToggleMute: vi.fn(), onToggleTranscript: vi.fn(), onEnd: vi.fn() };
  const props = { ...barProps, ...callbacks, ...overrides };
  return { ...render(<CallBar {...props} />), props, callbacks };
}

describe("CallBar", () => {
  it("shows exactly the named mute, transcript and end controls in order", () => {
    renderBar({ avatar: <img alt="Steve avatar" src="/avatar.webp" /> });
    const group = within(screen.getByRole("group", { name: "Voice controls" }));
    const buttons = ["Mute mic", "Show transcript", "Hang up"].map((name) => group.getByRole("button", { name }));
    expect(group.getAllByRole("button")).toEqual(buttons);
    expect(buttons.map((button) => button.getAttribute("title"))).toEqual(["Mute audio", "Read transcript", "End voice session"]);
    expect(buttons[2]?.hasAttribute("aria-pressed")).toBe(false);
    const status = within(group.getByRole("status"));
    expect(status.getByText("Steve")).toBeDefined();
    expect(status.getByText("Listening")).toBeDefined();
    expect(group.queryByRole("img", { name: "Steve avatar" })).toBeNull();
    expect(group.getByAltText("Steve avatar").closest('[aria-hidden="true"]')).toBeTruthy();
  });

  it("reflects the mute and transcript states from props", () => {
    const { props, rerender } = renderBar();
    expect(screen.getByRole("button", { name: "Mute mic", pressed: false })).toBeDefined();
    expect(screen.getByRole("button", { name: "Show transcript", pressed: false })).toBeDefined();
    rerender(<CallBar {...props} muted transcriptShown />);
    expect(screen.getByRole("button", { name: "Mute mic", pressed: true })).toBeDefined();
    expect(screen.getByRole("button", { name: "Show transcript", pressed: true })).toBeDefined();
  });

  it("disables only mute while connecting", () => {
    const { callbacks } = renderBar({ live: false });
    const mute = screen.getByRole<HTMLButtonElement>("button", { name: "Mute mic" });
    expect(mute.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Show transcript" }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Hang up" }).disabled).toBe(false);
    fireEvent.click(mute);
    expect(callbacks.onToggleMute).not.toHaveBeenCalled();
  });

  it.each([
    ["Mute mic", "onToggleMute"],
    ["Show transcript", "onToggleTranscript"],
    ["Hang up", "onEnd"],
  ] as const)("dispatches %s to just %s once", (label, handler) => {
    const { callbacks } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: label }));
    for (const [name, callback] of Object.entries(callbacks)) {
      expect(callback).toHaveBeenCalledTimes(name === handler ? 1 : 0);
    }
  });

  it.each([
    [true, "listening"],
    [true, "speaking"],
    [false, "listening"],
    [true, undefined],
  ] as const)("shows a decorative wave only with live activity (%s, %s)", (live, activity) => {
    renderBar({ live, ...(activity && { activity }) });
    const wave = screen.getByRole("group", { name: "Voice controls" }).querySelector("[data-activity]");
    if (live && activity) {
      expect(wave?.getAttribute("data-activity")).toBe(activity);
      expect(wave?.getAttribute("aria-hidden")).toBe("true");
    } else {
      expect(wave).toBeNull();
    }
  });

  it("leaves blank labels, titles and status text out", () => {
    const blank = " \t\n ";
    const copy = { mute: blank, transcript: blank, end: blank };
    renderBar({ groupLabel: blank, title: blank, subtitle: blank, labels: copy, titles: copy });
    const group = screen.getByRole("group");
    expect(group.hasAttribute("aria-label")).toBe(false);
    expect(within(group).getByRole("status").childNodes).toHaveLength(0);
    for (const button of within(group).getAllByRole("button")) {
      expect(button.hasAttribute("aria-label")).toBe(false);
      expect(button.hasAttribute("title")).toBe(false);
    }
  });
});

describe("CallPanel", () => {
  it("names the section by its heading and runs the action once", () => {
    const onAction = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<CallPanel image={<img alt="" src="/m.webp" />} heading=" Ended " actionLabel=" Again " onAction={onAction} actionRef={ref} />);
    const region = screen.getByRole("region", { name: "Ended" });
    expect(within(region).getByRole("heading", { level: 2 }).textContent).toBe("Ended");
    const button = within(region).getByRole("button", { name: "Again" });
    expect(ref.current).toBe(button);
    fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("shows a status message and leaves out the action without a handler or a blank label", () => {
    const { rerender } = render(<CallPanel image={null} status=" Cut off " actionLabel="Retry" />);
    expect(screen.getByRole("status").textContent).toBe("Cut off");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    rerender(<CallPanel image={null} status="Cut off" actionLabel=" " onAction={vi.fn()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("ThinkingTrace", () => {
  const steps = [
    { id: "read", title: "Reading", status: "done" },
    { id: "search", title: "Searching", status: "doing", tag: "Directory" },
    { id: "answer", title: "Preparing", status: "failed", detail: "Unavailable" },
  ] as const;

  it("controls a hidden panel and exposes step statuses and progress text when expanded", () => {
    const { container } = render(<ThinkingTrace kind="summary" steps={steps} label="3 steps"
      inProgressLabel="(in progress)" />);
    const summary = screen.getByRole("button", { name: "3 steps" });
    const panel = container.querySelector<HTMLElement>(`[id="${summary.getAttribute("aria-controls")}"]`);
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.hidden).toBe(true);
    fireEvent.click(summary);
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.hidden).toBe(false);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual(["done", "doing", "failed"]);
    expect(rows[1]?.querySelector(".ui-thinking-trace__sr")?.textContent).toBe(" (in progress)");
    expect(rows[1]?.textContent).toContain("Directory");
    expect(rows[2]?.textContent).toContain("Unavailable");
    fireEvent.click(summary);
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.hidden).toBe(true);
  });

  it("shows the supplied face, updates the elapsed label and clears its timer on unmount", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const elapsedLabel = (ms: number) => `${ms / 1000} seconds`;
      const { unmount } = render(<ThinkingTrace kind="live" steps={steps} label="Thinking…"
        statusLabel="Thinking" inProgressLabel="(in progress)" faceSrc="/thinking.webp"
        startedAt={Date.now()} elapsedLabel={elapsedLabel} />);
      const live = screen.getByRole("status", { name: "Thinking" });
      expect(live.getAttribute("aria-live")).toBe("polite");
      expect(live.querySelector("img")?.getAttribute("src")).toBe("/thinking.webp");
      expect(within(live).getByText("0 seconds")).toBeTruthy();
      await act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(within(live).getByText("2 seconds")).toBeTruthy();
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("DirectoryResults", () => {
  it("keeps practitioner disclosures and the supplied link, source and refine action", () => {
    const onRefine = vi.fn();
    render(<DirectoryResults label="Results" specialty="General practice" place="75011 · Sector 1"
      items={[{ id: "demo", name: "Camille Martin", description: "Paris", address: "75011 Paris",
        phone: "0100000000", bookingLink: <a href="/booking?practitioner=demo">Book</a> }]}
      source="Directory source" refineLabel="Refine" onRefine={onRefine} />);
    const region = screen.getByRole("region", { name: "Results" });
    expect(within(region).getByRole("heading", { name: "General practice" })).toBeTruthy();
    expect(within(region).getByText("75011 · Sector 1")).toBeTruthy();
    const details = within(region).getByRole("listitem").querySelector("details");
    const summary = details?.querySelector("summary");
    expect(details?.open).toBe(false);
    expect(summary?.textContent).toBe("Camille MartinParis");
    expect(details?.querySelector("a")?.getAttribute("href")).toBe("/booking?practitioner=demo");
    expect(details?.textContent).toContain("75011 Paris");
    expect(details?.textContent).toContain("0100000000");
    expect(screen.getByText("Directory source")).toBeTruthy();
    fireEvent.click(within(region).getByRole("button", { name: "Refine" }));
    expect(onRefine).toHaveBeenCalledTimes(1);
  });

  it("omits the list and absent optional controls for empty results", () => {
    render(<DirectoryResults label="Results" specialty="General practice" place="75011"
      items={[]} refineLabel="Refine" />);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("button", { name: "Refine" })).toBeNull();
    expect(document.querySelector(".ui-directory-results__source")).toBeNull();
  });
});
