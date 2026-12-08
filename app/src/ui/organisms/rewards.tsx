import type { ReactNode } from "react";
import { CardSurface, Heading, Icon, Tag, Text } from "../atoms";

type RewardsWalletProps = {
  label: string;
  balance: number | null;
  lockedTitle: string;
  hint: string;
  glyph: ReactNode;
  mascot: ReactNode;
};

export function RewardsWallet({ label, balance, lockedTitle, hint, glyph, mascot }: RewardsWalletProps) {
  const locked = balance === null;
  return (
    <section className="ui-rewards-wallet" data-locked={locked || undefined} aria-label={label}>
      <CardSurface>
        <div className="ui-rewards-wallet__copy">
          <Tag tone={locked ? "lavender" : "peach"}>{label}</Tag>
          <Heading level={2}>{locked ? lockedTitle : <>{glyph}{balance}</>}</Heading>
          <Text variant="caption">{hint}</Text>
        </div>
        {mascot}
      </CardSurface>
    </section>
  );
}

type RewardItem = { id: string; title: string; partner: string; cost: number; tone: "indigo" | "teal" | "orange" };
type RewardsListProps = {
  title: string;
  subtitle: string;
  items: readonly RewardItem[];
  balance: number | null;
  readyLabel: string;
  glyph: ReactNode;
};

export function RewardsList({ title, subtitle, items, balance, readyLabel, glyph }: RewardsListProps) {
  const locked = balance === null;
  return (
    <section className="ui-rewards-list" data-locked={locked || undefined} aria-label={title}>
      <CardSurface>
        <header className="ui-rewards-list__header">
          <Heading level={2}>{title}</Heading>
          {locked ? <Tag><Icon name="lock" />{subtitle}</Tag> : <Text variant="caption">{subtitle}</Text>}
        </header>
        <ul role="list">
          {items.map(({ id, title, partner, cost, tone }) => {
            const max = cost > 0 ? cost : 1;
            const value = cost <= 0 ? max : Math.max(0, Math.min(balance ?? 0, max));
            return (
              <li key={id}>
                <span className="ui-rewards-list__badge" data-tone={tone} aria-hidden="true">
                  {locked ? <Icon name="lock" /> : glyph}
                </span>
                <div className="ui-rewards-list__copy">
                  <strong>{title}</strong>
                  <Text variant="caption">{partner}</Text>
                  {locked ? null : <progress aria-label={title} value={value} max={max} />}
                </div>
                {!locked && balance >= cost ? <Tag tone="mint">{readyLabel}</Tag> : (
                  <span className="ui-rewards-list__cost">{cost}{glyph}</span>
                )}
              </li>
            );
          })}
        </ul>
      </CardSurface>
    </section>
  );
}

type BerriesButtonProps = {
  balance: number | null;
  lockedLabel: string;
  label: string;
  pressed: boolean;
  glyph: ReactNode;
  onClick: () => void;
};

export function BerriesButton({ balance, lockedLabel, label, pressed, glyph, onClick }: BerriesButtonProps) {
  const locked = balance === null;
  return (
    <button type="button" className="ui-berries-button" data-locked={locked || undefined}
      aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {locked ? <Icon name="lock" /> : glyph}
      {balance ?? lockedLabel}
    </button>
  );
}
