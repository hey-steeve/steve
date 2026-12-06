// @vitest-environment happy-dom

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { createTranslator } from "../i18n";
import DocumentsPage from "./documents/page";
import InboxPage from "./inbox/page";

vi.mock("../i18n/server", () => ({ getT: async () => createTranslator("fr"), getLocale: async () => "fr" }));
vi.mock("../server/demo/demo-runtime.ts", () => ({ getDemoRuntime: () => ({}) }));
vi.mock("../server/inbox/inbox-read.ts", () => ({
  readInboxView: async () => ({ pending: { status: "ok", count: 0, items: [] }, received: { status: "ok", items: [] } }),
}));
vi.mock("../server/documents/documents-read", () => ({ readDocumentList: async () => ({ status: "ok", count: 0, items: [] }) }));

it("renders the empty Documents tab with its own chat origin", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await DocumentsPage());
  expect(host.querySelector("main .ui-tab-template h1")?.textContent).toBe("Documents");
  expect(host.querySelector(".ui-empty-state h2")?.textContent).toBe("Aucun document");
  expect(host.querySelector(".ui-empty-state")?.textContent).toContain("Tes documents apparaîtront ici.");
  const active = host.querySelector('.ui-pill-nav [aria-current="page"]');
  expect(active?.getAttribute("href")).toBe("/documents");
  expect(active?.textContent).toBe("Documents");
  expect(host.querySelector(".ui-pill-nav__steve")?.getAttribute("href")).toBe("/chat?from=documents");
});

it("renders an empty Inbox with a link back to Home", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(await InboxPage());
  expect(host.querySelector("main .ui-detail-template h1")?.textContent).toBe("Boîte de réception");
  expect(host.querySelector(".ui-empty-state h2")?.textContent).toBe("Aucun message à traiter");
  expect(host.querySelector(".ui-empty-state")?.textContent).toContain("Les confirmations et les documents reçus apparaîtront ici.");
  expect(host.querySelector('a[aria-label="Retour"]')?.getAttribute("href")).toBe("/");
  expect(host.querySelector("nav")).toBeNull();
});
