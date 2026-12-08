"use client";

import { useEffect, useState } from "react";
import { isMember, usePlan } from "../community/plan";
import { useT } from "../i18n";
import { Tag } from "../ui/atoms/tag";
import "../app/chat/home-memory.css";

type StyleKey = "address" | "tone" | "calls";

export type AgentStyle = Readonly<Record<StyleKey, string>>;

const defaultStyle: AgentStyle = { address: "tu", tone: "doux", calls: "soir" };
const styleKey = "steve.agent.style.v1";

const styleOptions: Readonly<Record<StyleKey, readonly { readonly value: string; readonly label: string }[]>> = {
  address: [
    { value: "tu", label: "Casual" },
    { value: "vous", label: "Formal" },
  ],
  tone: [
    { value: "doux", label: "Gentle" },
    { value: "direct", label: "Direct" },
    { value: "drole", label: "Playful" },
  ],
  calls: [
    { value: "soir", label: "Evenings" },
    { value: "samedi", label: "Saturday morning" },
    { value: "jamais", label: "Never" },
  ],
};

const styleLabels: Record<StyleKey, string> = {
  address: "How I talk to you",
  tone: "My tone",
  calls: "When I call you",
};

function readStyle(): AgentStyle {
  try {
    const raw = window.localStorage.getItem(styleKey);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaultStyle;
    const pick = (key: StyleKey): string => {
      const value: unknown = Reflect.get(parsed, key);
      return styleOptions[key].find((option) => option.value === value)?.value ?? defaultStyle[key];
    };
    return { address: pick("address"), tone: pick("tone"), calls: pick("calls") };
  } catch {
    return defaultStyle;
  }
}

// The person shapes their own Steve: how it speaks and when it may call.
export function AgentStyleCard() {
  const member = isMember(usePlan());
  const t = useT();
  const [style, setStyle] = useState<AgentStyle>(defaultStyle);

  useEffect(() => {
    setStyle(readStyle());
  }, []);

  function choose(key: StyleKey, value: string) {
    const next = { ...style, [key]: value };
    setStyle(next);
    try {
      window.localStorage.setItem(styleKey, JSON.stringify(next));
    } catch {
      // Storage can be blocked; the choice holds for this session.
    }
  }

  const keys: readonly StyleKey[] = ["address", "tone", "calls"];
  return (
    <section id="ton-steve" className="steve-card agent-style" aria-labelledby="agent-style-title">
      <div className="agent-style-head">
        <h2 id="agent-style-title" className="steve-card-title">Your Steve</h2>
        <span className="steve-detail-secondary">It adapts to you</span>
      </div>
      {keys.map((key) => {
        const locked = key === "calls" && !member;
        return (
          <fieldset key={key} className="agent-style-group" disabled={locked} data-locked={locked ? "" : undefined}>
            <legend>
              {styleLabels[key]}
              {locked ? <Tag>{t("profile.plan.withAlan")}</Tag> : null}
            </legend>
            <div className="agent-style-options">
              {styleOptions[key].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={!locked && style[key] === option.value}
                  onClick={() => choose(key, option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
        );
      })}
      <p className="agent-style-preview">
        <span aria-hidden="true">«</span> {previewLine(style)} <span aria-hidden="true">»</span>
      </p>
    </section>
  );
}

export function previewLine(style: AgentStyle): string {
  const you = style.address === "tu";
  if (style.tone === "direct") {
    return you ? "Your appointment is Tuesday at 6:30 pm. I’ll remind you the day before." : "Your appointment is on Tuesday at 6:30 pm. I will remind you the day before.";
  }
  if (style.tone === "drole") {
    return you
      ? "Tuesday 6:30 pm, all set! Your knee and I are counting on you."
      : "Tuesday 6:30 pm, all set! Your calendar and I are counting on you.";
  }
  return you
    ? "I found a slot Tuesday at 6:30 pm, after work. Does that work?"
    : "I found a slot on Tuesday at 6:30 pm, after your working day. Would that suit you?";
}
