import type { ReactNode } from "react";

export function CardSurface({ children }: { children: ReactNode }) {
  return <div className="ui-card-surface">{children}</div>;
}
