"use client";

import { useSyncExternalStore } from "react";
import { isPlan, planCookieString } from "./plan-cookie";
import type { Plan } from "./plan-cookie";

export type { Plan };

// The demo runs two profiles side by side: an Alan member, who gets every
// feature, and a free account, who sees the premium features locked in grey.
export const plans: readonly Plan[] = ["alan", "free"];

export const planLabels: Record<Plan, string> = {
  alan: "Alan member",
  free: "No subscription",
};

export type PremiumFeature = "berries" | "booking-call" | "phone-reminders" | "memory";

// What a free account cannot use. Chat, directory, agenda and challenges stay
// free; Berries and everything where Steve acts for you are for members.
export const premiumFeatures: Record<PremiumFeature, { readonly title: string; readonly detail: string }> = {
  berries: { title: "Berries and rewards", detail: "Earn Berries with every challenge" },
  "booking-call": { title: "Steve calls the practice", detail: "Books the appointment for you" },
  "phone-reminders": { title: "Reminder calls", detail: "Steve calls you before each appointment" },
  memory: { title: "Long memory", detail: "Steve remembers everything, call after call" },
};

export function isMember(plan: Plan): boolean {
  return plan === "alan";
}

// Alan's App Store listing. A search link keeps the demo honest if the
// listing id changes.
export const alanAppStoreUrl = "https://apps.apple.com/fr/search?term=alan%20assurance%20sant%C3%A9";

const storageKey = "steve.plan.v1";
const listeners = new Set<() => void>();
let current: Plan | null = null;

// The server reads the plan from this cookie, so a free account is gated there too.
function writeCookie(plan: Plan): void {
  try {
    document.cookie = planCookieString(plan);
  } catch {
    // Cookies can be blocked; the client gate still holds.
  }
}

function read(): Plan {
  if (current !== null) return current;
  current = "alan";
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (isPlan(saved)) {
      current = saved;
    }
  } catch {
    current = "alan";
  }
  // No valid saved plan: align the cookie with the default so a stale "free" cookie cannot lock the server.
  writeCookie(current);
  return current;
}

export function getPlan(): Plan {
  return read();
}

// Gate for action handlers. The UI greys features out; each destination
// calls this too, so a free account cannot reach a premium action directly.
export function allowPremiumAction(_feature: PremiumFeature): boolean {
  return isMember(read());
}

export function setPlan(plan: Plan): void {
  current = plan;
  try {
    window.localStorage.setItem(storageKey, plan);
  } catch {
    // Storage can be blocked; the plan still holds for this session.
  }
  writeCookie(plan);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlan(): Plan {
  return useSyncExternalStore(subscribe, read, () => "alan");
}
