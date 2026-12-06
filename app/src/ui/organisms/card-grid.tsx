import type { ComponentProps, ReactNode } from "react";
import { ListRow, StatCard } from "../molecules";

type CardGridProps = { children: ReactNode } | {
  cards: readonly (ComponentProps<typeof StatCard> & { href: string })[];
  row: Omit<ComponentProps<typeof ListRow>, "onClick"> & { href: string };
  extraRow?: Omit<ComponentProps<typeof ListRow>, "onClick"> & { href: string };
};

export function CardGrid(props: CardGridProps) {
  const content = "children" in props ? props.children : (
    <>
      {props.cards.map((card) => <StatCard key={card.href} {...card} />)}
      <CardGridItem span="full"><ListRow {...props.row} /></CardGridItem>
      {props.extraRow && <CardGridItem span="full"><ListRow {...props.extraRow} /></CardGridItem>}
    </>
  );
  return <div className="ui-card-grid">{content}</div>;
}

/** Use span="full" on a direct CardGrid child to occupy both columns. */
export function CardGridItem({ children, span }: { children: ReactNode; span?: "full" }) {
  return <div className={span === "full" ? "ui-card-grid__full" : undefined}>{children}</div>;
}
