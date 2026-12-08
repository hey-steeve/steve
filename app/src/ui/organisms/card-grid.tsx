import type { ComponentProps, ReactNode } from "react";
import { ListRow, StatCard } from "../molecules";

type CardGridProps = { children: ReactNode } | {
  cards: readonly (ComponentProps<typeof StatCard> & { href: string })[];
  rows: readonly (Omit<ComponentProps<typeof ListRow>, "onClick"> & { href: string })[];
};

export function CardGrid(props: CardGridProps) {
  const content = "children" in props ? props.children : (
    <>
      {props.cards.map((card) => <StatCard key={card.href} {...card} />)}
      {props.rows.map((row) => <CardGridItem key={row.href} span="full"><ListRow {...row} /></CardGridItem>)}
    </>
  );
  return <div className="ui-card-grid">{content}</div>;
}

/** Use span="full" on a direct CardGrid child to occupy both columns. */
export function CardGridItem({ children, span }: { children: ReactNode; span?: "full" }) {
  return <div className={span === "full" ? "ui-card-grid__full" : undefined}>{children}</div>;
}
