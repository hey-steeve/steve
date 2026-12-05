import type { ReactNode } from "react";

type TextProps = {
  children: ReactNode;
  variant?: "body" | "caption" | "label";
};

export function Text({ children, variant = "body" }: TextProps) {
  return <span className={`ui-text ui-text--${variant}`}>{children}</span>;
}
