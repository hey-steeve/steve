import { Button } from "../atoms";

export function ChallengeReset({ label, onReset }: { label: string; onReset: () => void }) {
  return <Button className="ui-challenge-reset" variant="secondary" onClick={onReset}>{label}</Button>;
}
