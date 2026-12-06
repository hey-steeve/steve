"use client";

import type { ReactNode } from "react";
import { useT } from "../../i18n";

type TagProps =
  | { variant?: never; tone?: "neutral" | "lavender" | "peach" | "mint"; children: ReactNode }
  | { variant: "demo"; tone?: never; children?: never };

export function Tag(props: TagProps) {
  const t = useT();
  if (props.variant === "demo") {
    return <span className="ui-tag ui-tag--demo" data-demo-tag>{t("demo.tag")}</span>;
  }

  return <span className={`ui-tag ui-tag--${props.tone ?? "neutral"}`}>{props.children}</span>;
}
