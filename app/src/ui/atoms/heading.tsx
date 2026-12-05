import type { ReactNode } from "react";

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export function Heading({ children, level }: { children: ReactNode; level: HeadingLevel }) {
  const Tag: `h${HeadingLevel}` = `h${level}`;
  return <Tag className="ui-heading">{children}</Tag>;
}
