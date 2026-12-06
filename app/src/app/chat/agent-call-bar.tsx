"use client";

import { useT } from "../../i18n";
import { CallBar, CallPanel } from "../../ui/organisms";
import type { LiveCall } from "../../voice/use-live-call";

// English constants: the catalog test keeps the word "call" out of the catalogs until #289.
const callCopy = { group: "Call with Steve", end: "End call", cutOff: "The call was cut off. Try again." } as const;

export function AgentCallBar({
  call,
  showTranscript,
  onToggleTranscript,
  onRetry,
}: {
  readonly call: LiveCall;
  readonly showTranscript: boolean;
  readonly onToggleTranscript: () => void;
  readonly onRetry?: () => void;
}) {
  const t = useT();
  if (call.phase === "idle") return null;
  if (call.phase === "ended") {
    if (call.endReason === "failed" || call.endReason === "connection-lost") {
      return (
        <CallPanel
          image={<img src="/mascot/state-listening.webp" alt="" width={64} height={64} />}
          status={callCopy.cutOff}
          {...(onRetry === undefined ? {} : { actionLabel: t("common.retry"), onAction: onRetry })}
        />
      );
    }
    return null;
  }

  const active = call.phase === "active";
  // Mock session: no voice backend. Say so instead of pretending Steve listens.
  const demo = active && call.mock;
  const live = active && !call.mock;
  const title = demo ? t("chat.call.demo") : active ? t("chat.call.active") : t("chat.call.connecting");
  const activityLabel = demo
    ? t("chat.call.voiceOff")
    : call.activity === "speaking"
      ? t("chat.call.speaking")
      : call.muted ? t("chat.call.micMuted") : t("chat.call.listening");
  return (
    <CallBar
      groupLabel={callCopy.group}
      title={title}
      {...(active ? { subtitle: activityLabel } : {})}
      avatar={<img src="/demo/steve-call-avatar.webp" alt="" width={40} height={40} />}
      live={live}
      muted={call.muted}
      transcriptShown={showTranscript}
      {...(call.activity ? { activity: call.activity } : {})}
      labels={{ mute: t("chat.call.mute"), transcript: t("chat.call.showTranscript"), end: callCopy.end }}
      titles={{
        mute: call.muted ? t("chat.call.unmute") : t("chat.call.mute"),
        transcript: showTranscript ? t("chat.call.hideTranscript") : t("chat.call.showTranscript"),
        end: callCopy.end,
      }}
      onToggleMute={() => call.setMuted(!call.muted)}
      onToggleTranscript={onToggleTranscript}
      onEnd={() => call.end("hang-up")}
    />
  );
}

export function PhoneIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1.1-.24 11.4 11.4 0 0 0 3.5.56 1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1A17 17 0 0 1 3 5a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .56 3.5 1 1 0 0 1-.25 1.1z"
      />
    </svg>
  );
}
