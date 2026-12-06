// @vitest-environment happy-dom

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FeatureShell, featureNavItems } from "./feature-shell.js";
import { appTabs } from "./tabs.js";

const appRoutesDir = path.dirname(fileURLToPath(import.meta.url));

function missingRouteFiles(
  items: readonly { readonly href: string }[],
  routesDir: string,
): string[] {
  const missing: string[] = [];
  for (const { href } of items) {
    const segment = href.replace(/^\/+/, "");
    const pagePath = path.join(routesDir, segment, "page.tsx");
    if (!existsSync(pagePath)) {
      missing.push(href);
    }
  }
  return missing;
}

it("renders the shared shell with back navigation and the app tab bar", () => {
  const html = renderToStaticMarkup(
    createElement(FeatureShell, {
      current: "/directory",
      title: "Directory",
      badge: "Nouveau",
      headerMascot: { src: "/mascot/state-done.webp", width: 256, height: 256 },
      children: createElement("p", null, "Contenu"),
    }),
  );
  const host = document.createElement("div");
  host.innerHTML = html;
  expect(host.querySelector(".steve-back")?.getAttribute("href")).toBe("/");
  expect(host.querySelector(".app-search-pill")).toBeNull();
  expect(host.querySelector("h1")?.textContent).toBe("Directory");
  expect(host.querySelector(".steve-pill")?.textContent).toBe("Nouveau");
  expect(host.querySelector(".steve-header-mascot")?.getAttribute("src")).toBe(
    "/mascot/state-done.webp",
  );
  expect(host.querySelector('.app-tab[aria-current="page"]')).toBeNull();
  expect(host.querySelector(".app-tabbar-floating .app-tab-fab")?.getAttribute("href")).toBe("/chat?ecrire=1");
  expect(host.querySelector(".steve-nav")).toBeNull();
  expect(host.textContent).not.toContain("pas médecin");
});

it.each([
  ["/agenda", "Agenda", "agenda"],
  ["/challenges", "Défis", "challenges"],
] as const)("highlights the PillNav tab for %s", (current, label, id) => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    createElement(FeatureShell, { current, title: "Onglet", children: null }),
  );
  expect(host.querySelector(".steve-back")).toBeNull();
  expect(host.querySelector(".steve-topbar .app-search-pill")?.textContent).toBe("Search");
  expect(host.querySelector(".app-tabbar")).toBeNull();
  const active = host.querySelector('.ui-pill-nav [aria-current="page"]');
  expect(active?.getAttribute("href")).toBe(current);
  expect(active?.textContent).toBe(label);
  expect(host.querySelector(".ui-pill-nav__steve")?.getAttribute("href")).toBe(`/chat?from=${id}`);
});

it("links only to routes that have a page.tsx file on disk (BC-85)", () => {
  expect(missingRouteFiles(featureNavItems, appRoutesDir)).toEqual([]);
  expect(missingRouteFiles(appTabs, appRoutesDir)).toEqual([]);
  // Guard proof: a nonexistent route must be flagged by the same check.
  expect(
    missingRouteFiles(
      [...featureNavItems, { href: "/missing-route-proof" }],
      appRoutesDir,
    ),
  ).toEqual(["/missing-route-proof"]);
});
