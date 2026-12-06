import type { ReactNode } from "react";

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="ui-card-grid">{children}</div>;
}

/** Use span="full" on a direct CardGrid child to occupy both columns. */
export function CardGridItem({ children, span }: { children: ReactNode; span?: "full" }) {
  return <div className={span === "full" ? "ui-card-grid__full" : undefined}>{children}</div>;
}
