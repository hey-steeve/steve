// Plain module (no "use client") so server components can ask whether a
// route is a tab without crossing the client boundary.
export const appTabs = [
  { id: "home", href: "/", icon: "home" },
  { id: "agenda", href: "/agenda", icon: "calendar" },
  { id: "documents", href: "/documents", icon: "folder" },
  { id: "challenges", href: "/challenges", icon: "trophy" },
] as const;

type Tab = (typeof appTabs)[number];
export const steveHref = "/chat";

export function tabIdFor(path: string): Tab["id"] | undefined {
  return appTabs.find((tab) => tab.href === path)?.id;
}

export function tabIndexFor(current: string): number | null {
  const index = appTabs.findIndex((tab) => tab.href === current);
  return index < 0 ? null : index;
}

export function isTabRoute(current: string): boolean {
  return tabIdFor(current) !== undefined;
}

export function steveHrefFor(from: Tab["id"]): string {
  return `${steveHref}?from=${from}`;
}

export function returnHrefFor(fromParam: unknown): Tab["href"] {
  return appTabs.find((tab) => tab.id === fromParam)?.href ?? "/";
}
