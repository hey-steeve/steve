"use client";

import type { ReactNode } from "react";
import { Button } from "../atoms";

type ControlCopy = { mute: string; transcript: string; end: string };

type CallBarProps = {
  groupLabel: string;
  title: string;
  subtitle?: string;
  avatar?: ReactNode;
  live: boolean;
  muted: boolean;
  transcriptShown: boolean;
  activity?: "listening" | "speaking";
  labels: ControlCopy;
  titles: ControlCopy;
  onToggleMute: () => void;
  onToggleTranscript: () => void;
  onEnd: () => void;
};

export function CallBar({
  groupLabel, title, subtitle, avatar, live, muted, transcriptShown, activity,
  labels, titles, onToggleMute, onToggleTranscript, onEnd,
}: CallBarProps) {
  const heading = title.trim();
  const detail = subtitle?.trim();

  return (
    <div className="ui-call-bar" role="group" aria-label={groupLabel.trim() || undefined}>
      {avatar != null && <span className="ui-call-bar__avatar" aria-hidden="true">{avatar}</span>}
      <span className="ui-call-bar__status" role="status">
        {heading && <strong>{heading}</strong>}
        {detail && <span>{detail}</span>}
      </span>
      {live && activity && (
        <span className="ui-call-bar__wave" data-activity={activity} aria-hidden="true">
          <span /><span /><span />
        </span>
      )}
      <Button variant="secondary" leadingIcon={muted ? "mic-off" : "mic"} disabled={!live}
        aria-label={labels.mute.trim() || undefined} title={titles.mute.trim() || undefined}
        aria-pressed={muted} onClick={onToggleMute} />
      <Button variant="secondary" leadingIcon="transcript"
        aria-label={labels.transcript.trim() || undefined} title={titles.transcript.trim() || undefined}
        aria-pressed={transcriptShown} onClick={onToggleTranscript} />
      <Button className="ui-call-bar__end" leadingIcon="phone"
        aria-label={labels.end.trim() || undefined} title={titles.end.trim() || undefined} onClick={onEnd} />
    </div>
  );
}
