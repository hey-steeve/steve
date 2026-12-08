import type { ComponentProps, ReactNode } from "react";
import { Button, Tag, Text } from "../atoms";
import { ChallengeSheet } from "./challenge-sheet";

type JoinSheetProps<Id extends string> = Omit<ComponentProps<typeof ChallengeSheet>, "children"> & {
  lines: readonly { id: string; from: "steve" | "me"; text: string }[];
  choices: readonly { id: Id; label: string }[];
  onChoose: (id: NoInfer<Id>) => void;
  confirmation?: {
    badge: string; title: string; days: string; berries: string; avatars: ReactNode; closingLine: string;
  } | undefined;
  doneLabel: string;
};

export function JoinSheet<Id extends string>({ lines, choices, onChoose, confirmation, doneLabel, ...sheet }: JoinSheetProps<Id>) {
  return (
    <ChallengeSheet {...sheet}>
      <ol className="ui-join-sheet__chat" role="list" aria-live="polite">
        {lines.map(({ id, from, text }) => <li key={id} className="ui-join-sheet__bubble" data-from={from}>{text}</li>)}
        {confirmation && (
          <>
            <li className="ui-join-sheet__confirmation">
              <Tag tone="mint">{confirmation.badge}</Tag>
              <div>
                <span>
                  <Text variant="label">{confirmation.title}</Text>
                  <Text variant="caption">{confirmation.days}{" · "}{confirmation.berries}</Text>
                </span>
                {confirmation.avatars}
              </div>
            </li>
            <li className="ui-join-sheet__bubble" data-from="steve">{confirmation.closingLine}</li>
          </>
        )}
      </ol>
      <div className="ui-join-sheet__choices">
        {confirmation ? <Button onClick={sheet.onClose}>{doneLabel}</Button> : choices.map(({ id, label }) => (
          <Button key={id} variant="secondary" onClick={() => onChoose(id)}>{label}</Button>
        ))}
      </div>
    </ChallengeSheet>
  );
}
