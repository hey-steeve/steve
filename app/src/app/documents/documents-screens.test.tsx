// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, resolveLocale, type Locale } from "../../i18n";
import { documentContent, summaryItem } from "../../server/view-models";
import { expectDemoTags } from "../../server/view-models/testing";
import DocumentDetailPage from "./[id]/page";
import DocumentsPage from "./page";

const preference = vi.hoisted(() => vi.fn<() => Locale | undefined>());
const push = vi.hoisted(() => vi.fn());
const readList = vi.hoisted(() => vi.fn());
const readDetail = vi.hoisted(() => vi.fn());
const readRecipients = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []));
vi.mock("../../i18n/server", () => ({
  getLocale: async () => resolveLocale(preference()),
  getT: async () => createTranslator(resolveLocale(preference())),
}));
vi.mock("../../server/demo/demo-runtime", () => ({ getDemoRuntime: () => ({}) }));
vi.mock("../../server/documents/documents-read", () => ({ readDocumentList: readList, readDocumentDetail: readDetail }));
vi.mock("../../server/documents/send-recipients-read", () => ({ readSendRecipients: readRecipients }));
vi.mock("./[id]/actions", () => ({ sendDocumentAction: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); preference.mockReset(); });

const doc = documentContent("doc-1", "Compte rendu");
const summary = summaryItem("summary-doc-1", "doc-1", "Le document mentionne un suivi.");
const row = { document: doc, storedAt: "2026-11-12T10:00:00Z", summary };
const wrap = (ui: ReactNode, locale: Locale) => <LocaleProvider locale={locale}>{ui}</LocaleProvider>;
const detail = (over: object = {}) => ({
  status: "ok", document: { ...doc, fileName: "cr.pdf", storedAt: "2026-11-12T10:00:00Z", sizeBytes: 2048, text: "Ligne 1\nLigne 2" }, summary, ...over,
});

it("lists documents with a Demo tag on the summary only, in French", async () => {
  readList.mockResolvedValue({ status: "ok", count: 1, items: [row] });
  const { container } = render(wrap(await DocumentsPage(), "fr"));
  expect(container.querySelectorAll("h1")).toHaveLength(1);
  expect(container.querySelector("h1")?.textContent).toBe("Documents");
  expect(container.textContent).toContain("PDF enregistré");
  expect(container.textContent).toContain("Tes derniers PDF");
  expect(container.textContent).toContain("12 nov. 2026");
  expect(container.textContent).toContain("Le document mentionne un suivi.");
  expectDemoTags(container, [doc, summary]);
  expect(container.querySelector('.ui-pill-nav [aria-current="page"]')?.getAttribute("href")).toBe("/documents");
});

it("lists documents in English", async () => {
  preference.mockReturnValue("en");
  readList.mockResolvedValue({ status: "ok", count: 2, items: [row, { ...row, document: documentContent("doc-2", "Invoice"), summary: null }] });
  const { container } = render(wrap(await DocumentsPage(), "en"));
  expect(container.textContent).toContain("saved PDFs");
  expect(container.textContent).toContain("Your latest PDFs");
  expect(container.textContent).toContain("Summary");
});

it("pushes the detail route when a row is opened", async () => {
  readList.mockResolvedValue({ status: "ok", count: 1, items: [{ ...row, document: documentContent("a b/1", "Doc") }] });
  const { getByRole } = render(wrap(await DocumentsPage(), "fr"));
  fireEvent.click(getByRole("button", { name: "Ouvrir Doc" }));
  expect(push).toHaveBeenCalledWith("/documents/a%20b%2F1");
});

it("shows the empty state", async () => {
  readList.mockResolvedValue({ status: "ok", count: 0, items: [] });
  const { container } = render(wrap(await DocumentsPage(), "fr"));
  expect(container.querySelector(".ui-empty-state")?.textContent).toContain("Aucun document");
  expect(container.querySelector(".ui-pill-nav__steve")?.getAttribute("href")).toBe("/chat?from=documents");
});

it("shows a safe error line, never raw error text", async () => {
  readList.mockResolvedValue({ status: "error" });
  const { container } = render(wrap(await DocumentsPage(), "fr"));
  expect(container.querySelector(".ui-empty-state")?.textContent).toContain("Impossible d’afficher tes documents");
  readList.mockRejectedValue(new Error("secret path /var/x"));
  cleanup();
  const again = render(wrap(await DocumentsPage(), "fr"));
  expect(again.container.textContent).not.toContain("secret");
  expect(again.container.textContent).toContain("Impossible d’afficher tes documents");
});

it("detail keeps the Demo tag on the summary and none on the real content", async () => {
  readDetail.mockResolvedValue(detail());
  const { container } = render(wrap(await DocumentDetailPage({ params: Promise.resolve({ id: "doc-1" }) }), "fr"));
  expect(container.querySelectorAll("h1")).toHaveLength(1);
  expect(container.querySelector("h1")?.textContent).toBe("Compte rendu");
  expect(container.querySelector('a[aria-label="Retour"]')?.getAttribute("href")).toBe("/documents");
  expect(container.textContent).toContain("2 Ko");
  expect(container.textContent).toContain("Ligne 1\nLigne 2");
  expectDemoTags(container, [summary, doc]);
  const headings = Array.from(container.querySelectorAll("h2")).map((h) => h.textContent);
  expect(headings).toEqual(["Résumé", "Contenu du PDF"]);
});

it("detail without a summary shows a factual line and no Demo tag", async () => {
  preference.mockReturnValue("en");
  readDetail.mockResolvedValue(detail({ summary: null }));
  const { container } = render(wrap(await DocumentDetailPage({ params: Promise.resolve({ id: "doc-1" }) }), "en"));
  expect(container.textContent).toContain("No summary for this document.");
  expect(container.querySelector("[data-demo-tag]")).toBeNull();
});

it("detail calls notFound and shows a safe error", async () => {
  readDetail.mockResolvedValue({ status: "not-found" });
  await expect(DocumentDetailPage({ params: Promise.resolve({ id: "x" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  readDetail.mockResolvedValue({ status: "error" });
  const { container } = render(wrap(await DocumentDetailPage({ params: Promise.resolve({ id: "x" }) }), "fr"));
  expect(container.textContent).toContain("Impossible d’afficher ce document");
});

it("shows the send flow on the detail with the recipient labels only", async () => {
  readDetail.mockResolvedValue(detail());
  readRecipients.mockResolvedValue([{ id: "demo-recipient-alpha", label: "Dr Synthetic Alpha" }]);
  const { container } = render(wrap(await DocumentDetailPage({ params: Promise.resolve({ id: "doc-1" }) }), "fr"));
  expect(container.textContent).toContain("Envoyer ce document");
  expect(container.textContent).toContain("Dr Synthetic Alpha");
  expect(container.querySelector("input[type=text], input[type=email]")).toBeNull();
});

it("hides the send flow when no recipient is available", async () => {
  readDetail.mockResolvedValue(detail());
  readRecipients.mockResolvedValue([]);
  const { container } = render(wrap(await DocumentDetailPage({ params: Promise.resolve({ id: "doc-1" }) }), "fr"));
  expect(container.textContent).not.toContain("Envoyer ce document");
});
