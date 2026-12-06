"use client";

import type { Ref } from "react";
import { Button } from "../atoms";

type ComposerProps = {
  variant: "home" | "thread";
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  label: string;
  maxLength?: number;
  attach?: { label: string };
  action: { kind: "send"; label: string } | { kind: "dictate"; label: string; listening: boolean; supported: boolean };
  onAction?: () => void;
  disabled?: boolean;
  /** Disables only the action button, for example while a reply is pending. */
  actionDisabled?: boolean;
  /** Gives the caller the textarea, for focus and auto-size. */
  fieldRef?: Ref<HTMLTextAreaElement>;
};

export function Composer({
  variant, value, onChange, onSubmit, placeholder, label, maxLength, attach, action, onAction, disabled, actionDisabled, fieldRef,
}: ComposerProps) {
  const actionIcon = action.kind === "send" ? "arrow-right" : action.supported ? "mic" : "mic-off";

  return (
    <div className={`ui-composer ui-composer--${variant}`}>
      {variant === "thread" && attach && (
        <Button className="ui-composer__attach" variant="secondary" leadingIcon="plus"
          aria-label={attach.label.trim() || undefined} disabled />
      )}
      <div className="ui-composer__field">
        <textarea ref={fieldRef} value={value} rows={1} maxLength={maxLength} disabled={disabled}
          placeholder={placeholder.trim() || undefined} aria-label={label.trim() || undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (!disabled && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSubmit();
            }
          }} />
      </div>
      <Button className={`ui-composer__action--${action.kind}`} leadingIcon={actionIcon}
        aria-label={action.label.trim() || undefined} disabled={(disabled ?? false) || (actionDisabled ?? false)}
        aria-pressed={action.kind === "dictate" ? action.listening : undefined}
        onClick={action.kind === "send" ? onSubmit : onAction} />
    </div>
  );
}
