import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { allowlist, boundaryProblems, crossRouteImports, importSpecifiers, routes } from "./route-boundary";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const appDir = join(repoRoot, "app/src/app");
const BASELINE = Object.freeze([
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
]);
const chatImporter = "app/src/app/chat/new-file.tsx";
const target = "app/src/app/challenges/community-ui";

function productionFiles(directory: string): string[] {
  return readdirSync(join(repoRoot, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return productionFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const realFiles = Object.fromEntries(
  routes.flatMap((route) => productionFiles(`app/src/app/${route}`)).map((path) => [path, readFileSync(join(repoRoot, path), "utf8")]),
);

describe("route boundary on the repo", () => {
  it("lists exactly the screen folders with a page.tsx", () => {
    const screens = readdirSync(appDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !["api", "ui"].includes(entry.name))
      .filter((entry) => existsSync(join(appDir, entry.name, "page.tsx")))
      .map((entry) => entry.name);
    expect([...routes].sort()).toEqual(screens.sort());
  });

  it("matches the live allowlist exactly", () => {
    expect(boundaryProblems(realFiles)).toEqual([]);
  });

  it("only shrinks the frozen baseline", () => {
    expect(allowlist.every((row) => BASELINE.includes(row))).toBe(true);
    expect(BASELINE).toHaveLength(10);
  });
});

describe("route boundary check", () => {
  const noRows: string[] = [];
  it.each([
    ["relative", 'import { A } from "../challenges/community-ui";'],
    ["alias", 'import { A } from "@/app/challenges/community-ui";'],
    ["dynamic", 'const A = await import("../challenges/community-ui");'],
    ["dynamic template", "const A = await import(`../challenges/community-ui`);"],
    ["export from", 'export { A } from "../challenges/community-ui";'],
    ["export star", 'export * from "../challenges/community-ui";'],
    ["import type", 'import type { A } from "../challenges/community-ui";'],
    ["side effect", 'import "../challenges/community-ui";'],
    ["multi-line", 'import {\n  A,\n  B,\n} from "../challenges/community-ui"\n'],
  ])("fails a new %s cross-route import", (_name, source) => {
    expect(boundaryProblems({ [chatImporter]: source }, noRows, noRows)).toEqual([
      `Cross-route import not allowed: ${chatImporter} -> ${target}`,
    ]);
  });

  it.each([
    ["relative barrel", 'import { A } from "../challenges";'],
    ["alias barrel", 'import { A } from "@/app/challenges";'],
  ])("fails a new %s cross-route import", (_name, source) => {
    expect(boundaryProblems({ [chatImporter]: source }, noRows, noRows)).toEqual([
      `Cross-route import not allowed: ${chatImporter} -> app/src/app/challenges`,
    ]);
  });

  it("fails a stale row when the import is gone", () => {
    const row = `${chatImporter} -> ${target}`;
    expect(boundaryProblems({ [chatImporter]: "export const a = 1;" }, [row], [row])).toEqual([
      `Stale allowlist row, remove it: ${row}`,
    ]);
  });

  it.each([
    "../challenges/community-ui",
    "../challenges/community-ui.tsx",
    "../challenges/community-ui.js",
    "./../challenges/community-ui",
    "../chat/../challenges/./community-ui",
    "../../app/challenges/community-ui",
    "@/app/challenges/community-ui",
    "@/app/challenges/community-ui.tsx",
    "@/./app/challenges/community-ui",
    "@/ui/../app/challenges/community-ui",
  ])("resolves %s to the same target and passes with a row", (spec) => {
    const row = `${chatImporter} -> ${target}`;
    const files = { [chatImporter]: `import { A } from "${spec}";` };
    expect(crossRouteImports(chatImporter, files[chatImporter])).toEqual([target]);
    expect(boundaryProblems(files, [row], [row])).toEqual([]);
    expect(boundaryProblems(files, noRows, noRows)).toHaveLength(1);
  });

  it.each([
    ["same route", "./home-view"],
    ["ui module", "../../ui/button"],
    ["chat module", "../../chat/home-summary"],
    ["community module", "../../community/plan"],
    ["@steve package", "@steve/triage"],
    ["api route", "../api/chat/route"],
    ["root shell", "../feature-shell"],
    ["alias outside routes", "@/ui/button"],
    ["node builtin", "node:path"],
  ])("allows a %s import", (_name, spec) => {
    expect(boundaryProblems({ [chatImporter]: `import { A } from "${spec}";` }, noRows, noRows)).toEqual([]);
  });

  it("ignores files outside route folders", () => {
    expect(crossRouteImports("app/src/app/tab-bar.tsx", 'import { A } from "./challenges/community-ui";')).toEqual([]);
  });

  it("ignores import-like text in comments", () => {
    const source = '// import { A } from "../challenges/community-ui";\n/* import("../challenges/community-ui") */\nexport const a = 1;';
    expect(importSpecifiers(source)).toEqual([]);
    expect(boundaryProblems({ [chatImporter]: source }, noRows, noRows)).toEqual([]);
  });

  it("fails a new row outside the baseline", () => {
    const row = `${chatImporter} -> ${target}`;
    const files = { [chatImporter]: 'import { A } from "../challenges/community-ui";' };
    expect(boundaryProblems(files, [row], noRows)).toEqual([
      `New allowlist row outside the baseline (the list only shrinks): ${row}`,
    ]);
  });

  it("fails duplicate or unsorted rows", () => {
    const rows = [`b -> ${target}`, `a -> ${target}`];
    expect(boundaryProblems({}, rows, rows)).toContain("Allowlist must be unique and sorted");
    const row = `a -> ${target}`;
    expect(boundaryProblems({}, [row, row], [row, row])).toContain("Allowlist must be unique and sorted");
  });
});
