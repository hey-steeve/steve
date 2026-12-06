"use client";

import type { ComponentProps } from "react";
import { useT } from "../../i18n";
import { Avatar, Icon } from "../atoms";

type TabId = "home" | "agenda" | "documents" | "challenges";
type NavItem<Id extends TabId = TabId> = {
  id: Id;
  href: string;
  icon: ComponentProps<typeof Icon>["name"];
};

type PillNavProps = {
  items: readonly [NavItem<"home">, NavItem<"agenda">, NavItem<"documents">, NavItem<"challenges">];
  center: { href: string };
  active: TabId | "steve" | undefined;
};

export function PillNav({ items, center, active }: PillNavProps) {
  const t = useT();
  const [home, agenda, documents, challenges] = items;

  function tab({ id, href, icon }: NavItem) {
    return (
      <a className="ui-pill-nav__tab" href={href} aria-current={active === id ? "page" : undefined}>
        <Icon name={icon} />
        <span>{t(`nav.${id}`)}</span>
      </a>
    );
  }

  return (
    <nav className="ui-pill-nav" aria-label={t("nav.label")}>
      {tab(home)}
      {tab(agenda)}
      <a className="ui-pill-nav__steve" href={center.href} aria-label={t("nav.steve")}
        aria-current={active === "steve" ? "page" : undefined}>
        <Avatar src="/mascot/pfp-lavender-profile.webp" alt="" />
      </a>
      {tab(documents)}
      {tab(challenges)}
    </nav>
  );
}
