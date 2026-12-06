// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import type { LiveCall } from "../../voice/use-live-call";
import { AgentCallBar } from "./agent-call-bar";

afterEach(cleanup);

function makeCall(overrides: Partial<LiveCall> = {}): LiveCall {
  return {
    phase: "active",
    muted: false,
    activity: "listening",
    endReason: undefined,
    mock: false,
    start: vi.fn(),
    setMuted: vi.fn(),
    end: vi.fn(),
    ...overrides,
  };
}

function show(call: LiveCall, extra: { showTranscript?: boolean; onRetry?: () => void } = {}) {
  const onToggleTranscript = vi.fn();
  render(
    <LocaleProvider locale="en">
      <AgentCallBar call={call} showTranscript={extra.showTranscript ?? false} onToggleTranscript={onToggleTranscript} {...(extra.onRetry ? { onRetry: extra.onRetry } : {})} />
    </LocaleProvider>,
  );
  return onToggleTranscript;
}

it("connecting: status, disabled mute, working transcript and hang-up, no wave", () => {
  const call = makeCall({ phase: "connecting", activity: undefined });
  const toggle = show(call);
  expect(screen.getByRole("group", { name: "Call with Steve" })).toBeDefined();
  expect(screen.getByRole("status").textContent).toBe("Connecting…");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mute mic" }).disabled).toBe(true);
  expect(document.querySelector("[data-activity]")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show transcript" }));
  expect(toggle).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "End call" }));
  expect(call.end).toHaveBeenCalledExactlyOnceWith("hang-up");
});

it("active live: mute toggles, wave follows the activity, titles follow the state", () => {
  const call = makeCall({ activity: "speaking" });
  show(call, { showTranscript: true });
  expect(screen.getByRole("status").textContent).toBe("Steve is on the lineSteve is speaking");
  expect(document.querySelector("[data-activity]")?.getAttribute("data-activity")).toBe("speaking");
  const mute = screen.getByRole<HTMLButtonElement>("button", { name: "Mute mic" });
  expect(mute.disabled).toBe(false);
  expect(mute.getAttribute("aria-pressed")).toBe("false");
  expect(mute.title).toBe("Mute mic");
  const transcript = screen.getByRole("button", { name: "Show transcript" });
  expect(transcript.getAttribute("aria-pressed")).toBe("true");
  expect(transcript.title).toBe("Hide transcript");
  fireEvent.click(mute);
  expect(call.setMuted).toHaveBeenCalledExactlyOnceWith(true);
});

it("active live muted: pressed mute offers unmute and says the mic is muted", () => {
  const call = makeCall({ muted: true });
  show(call);
  const mute = screen.getByRole("button", { name: "Mute mic" });
  expect(mute.getAttribute("aria-pressed")).toBe("true");
  expect(mute.title).toBe("Unmute mic");
  expect(screen.getByRole("status").textContent).toContain("Mic muted");
  fireEvent.click(mute);
  expect(call.setMuted).toHaveBeenCalledExactlyOnceWith(false);
});

it("active mock (demo): says voice is off, no wave, mute disabled, hang-up works", () => {
  const call = makeCall({ mock: true });
  show(call);
  expect(screen.getByRole("status").textContent).toBe("Demo modeVoice off");
  expect(document.querySelector("[data-activity]")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mute mic" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "End call" }));
  expect(call.end).toHaveBeenCalledExactlyOnceWith("hang-up");
});

it.each(["failed", "connection-lost"] as const)("ended %s: cut-off status, mascot and one retry", (endReason) => {
  const onRetry = vi.fn();
  show(makeCall({ phase: "ended", endReason, activity: undefined }), { onRetry });
  expect(screen.getByRole("status").textContent).toBe("The call was cut off. Try again.");
  expect(document.querySelector("img")?.getAttribute("src")).toBe("/mascot/state-listening.webp");
  expect(screen.queryByRole("group")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it("ended failed without a retry handler shows no button", () => {
  show(makeCall({ phase: "ended", endReason: "failed", activity: undefined }));
  expect(screen.queryByRole("button")).toBeNull();
});

it.each(["hang-up"] as const)("ended %s and idle render nothing", (endReason) => {
  show(makeCall({ phase: "ended", endReason, activity: undefined }));
  expect(document.body.textContent).toBe("");
  cleanup();
  show(makeCall({ phase: "idle", activity: undefined }));
  expect(document.body.textContent).toBe("");
});
