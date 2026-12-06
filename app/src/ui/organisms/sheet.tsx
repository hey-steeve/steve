import type { ReactNode } from "react";

export function Sheet({ children, label }: { children: ReactNode; label?: string }) {
  const name = label?.trim();
  const Surface = name ? "section" : "div";
  return <Surface className="ui-sheet" aria-label={name || undefined}>{children}</Surface>;
}
