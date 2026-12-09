import { useId, type ReactNode, type Ref } from "react";
import { Button, Text } from "../atoms";

type ChallengeSheetProps = {
  title: string;
  subtitle?: string;
  avatar?: ReactNode;
  closeLabel: string;
  closeRef?: Ref<HTMLButtonElement>;
  onClose: () => void;
  children: ReactNode;
};

export function ChallengeSheet({ title, subtitle, avatar, closeLabel, closeRef, onClose, children }: ChallengeSheetProps) {
  const titleId = useId();
  return (
    <div className="ui-challenge-sheet">
      <button type="button" className="ui-challenge-sheet__backdrop" aria-hidden="true" aria-label={closeLabel} tabIndex={-1} onClick={onClose} />
      <section className="ui-challenge-sheet__dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="ui-challenge-sheet__header">
          {avatar}
          <div>
            <h2 id={titleId} className="ui-challenge-sheet__title">{title}</h2>
            {subtitle && <Text variant="caption">{subtitle}</Text>}
          </div>
          <Button ref={closeRef} variant="secondary" className="ui-challenge-sheet__close" aria-label={closeLabel} onClick={onClose}>{"×"}</Button>
        </header>
        {children}
      </section>
    </div>
  );
}
