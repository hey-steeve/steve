// Plain module (no "use client") so server components can ask whether a
// route is a tab without crossing the client boundary.
export const appTabs = [
  { id: "home", href: "/", icon: "home" },
  { id: "agenda", href: "/agenda", icon: "calendar" },
  { id: "documents", href: "/documents", icon: "folder" },
  { id: "challenges", href: "/challenges", icon: "trophy" },
] as const;

type Tab = (typeof appTabs)[number];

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

export function steveHrefFor(from: Tab["id"] | "lab"): string {
  return `/chat?from=${from}`;
}

export function returnHrefFor(fromParam: unknown): Tab["href"] | "/health" {
  if (fromParam === "lab") return "/health";
  return appTabs.find((tab) => tab.id === fromParam)?.href ?? "/";
}
