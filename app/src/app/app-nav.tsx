"use client";

import { PillNav } from "../ui/organisms";
import { appTabs, steveHrefFor, tabIdFor } from "./tabs";

export function AppNav({ current }: { readonly current: string }) {
  const active = tabIdFor(current);
  return (
    <div className="app-nav">
      <PillNav items={appTabs} center={{ href: steveHrefFor(active ?? "home") }} active={active} />
    </div>
  );
}
