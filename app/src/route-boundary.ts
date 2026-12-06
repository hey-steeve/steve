import { dirname, posix } from "node:path";

export const routes = ["agenda", "booking", "challenges", "chat", "directory", "documents", "inbox", "profile", "reminders"];
const appDir = "app/src/app/";

// Shrink-only: later screen issues remove rows, never add.
export const allowlist = [
  "app/src/app/agenda/agenda-client.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/booking/booking-client.tsx -> app/src/app/directory/demo-practitioners",
  "app/src/app/chat/home-community.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/chat/home-customize.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/chat/home-memory.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/chat/home-view.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/profile/profile-client.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/profile/profile-client.tsx -> app/src/app/chat/home-memory",
  "app/src/app/profile/profile-community.tsx -> app/src/app/challenges/community-ui",
  "app/src/app/reminders/reminders-client.tsx -> app/src/app/agenda/demo-reminder-schedule",
];

function routeOf(path: string): string | undefined {
  const [route] = path.startsWith(appDir) ? path.slice(appDir.length).split("/") : [];
  return route && routes.includes(route) ? route : undefined;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

export function importSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const patterns = [
    /(?:^|[;\s}])(?:import|export)\b[^;'"`]*?\bfrom\s*(["'])([^"'\n]+)\1/g,
    /(?:^|[;\s}])import\s*(["'])([^"'\n]+)\1/g,
    /\bimport\s*\(\s*(["'`])([^"'`$\n]+)\1\s*\)/g,
  ];
  return patterns.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[2] ?? ""));
}

export function resolveTarget(importer: string, specifier: string): string | undefined {
  const joined = specifier.startsWith("@/")
    ? `app/src/${specifier.slice(2)}`
    : specifier.startsWith(".")
      ? posix.join(dirname(importer), specifier)
      : undefined;
  return joined === undefined ? undefined : posix.normalize(joined).replace(/\.(tsx?|js)$/, "");
}

export function crossRouteImports(importer: string, source: string): string[] {
  const from = routeOf(importer);
  if (!from) return [];
  const targets = importSpecifiers(source).flatMap((spec) => resolveTarget(importer, spec) ?? []);
  return targets.filter((target) => routeOf(target) && routeOf(target) !== from);
}

export function boundaryProblems(
  files: Readonly<Record<string, string>>,
  rows: readonly string[] = allowlist,
  baseline: readonly string[] = allowlist,
): string[] {
  const found = new Set(
    Object.entries(files).flatMap(([file, source]) =>
      crossRouteImports(file, source).map((target) => `${file} -> ${target}`),
    ),
  );
  const problems = [
    ...rows.filter((row) => !baseline.includes(row)).map((row) => `New allowlist row outside the baseline (the list only shrinks): ${row}`),
    ...(rows.some((row, i) => i > 0 && row <= (rows[i - 1] ?? "")) ? ["Allowlist must be unique and sorted"] : []),
    ...rows.filter((row) => !found.has(row)).map((row) => `Stale allowlist row, remove it: ${row}`),
    ...[...found].filter((row) => !rows.includes(row)).map((row) => `Cross-route import not allowed: ${row}`),
  ];
  return problems;
}
