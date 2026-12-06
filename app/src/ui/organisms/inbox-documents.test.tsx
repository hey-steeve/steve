// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider, type Locale } from "../../i18n";
import { expectDemoTags, mixedProvenanceFixtures } from "../../server/view-models/testing";
import { ConfirmationCard, DocumentList } from "./index";

afterEach(cleanup);

const confirmation = {
  id: "confirmation", source: "live", status: "En attente de validation",
  name: "Dr Synthetic", subtitle: "Médecin généraliste",
  received: "E-mail reçu le 5 déc. à 08:42",
  proposed: { label: "Horaire proposé", value: "Mar. 8 déc. · 10:30" },
  confirmLabel: "Valider", declineLabel: "Ignorer",
  onConfirm: () => undefined, onDecline: () => undefined, actionsLabel: "Actions de confirmation",
} as const;

const renderCard = (props: Partial<ComponentProps<typeof ConfirmationCard>> = {}, locale: Locale = "fr") =>
  render(<LocaleProvider locale={locale}><ConfirmationCard {...confirmation} {...props} /></LocaleProvider>);

it("shows the proposed appointment and calls the matching action once", () => {
  const onConfirm = vi.fn();
  const onDecline = vi.fn();
  const note = "Ajout à l’agenda après validation.";
  renderCard({ onConfirm, onDecline, note });
  const article = screen.getByRole("article");
  const card = within(article);
  expect(article.getAttribute("data-item-id")).toBe(confirmation.id);
  expect(card.getByRole("heading", { name: confirmation.name, level: 3 })).toBeDefined();
  for (const text of [confirmation.status, confirmation.subtitle, confirmation.received, confirmation.proposed.label, confirmation.proposed.value]) {
    expect(card.getByText(text)).toBeDefined();
  }
  expect(article.contains(screen.getByText(note))).toBe(false);
  const actions = within(card.getByRole("group", { name: confirmation.actionsLabel }));
  const decline = actions.getByRole("button", { name: "Ignorer" });
  const confirm = actions.getByRole("button", { name: "Valider" });
  expect(actions.getAllByRole("button")).toEqual([decline, confirm]);
  fireEvent.click(confirm);
  expect(onConfirm).toHaveBeenCalledOnce();
  expect(onDecline).not.toHaveBeenCalled();
  fireEvent.click(decline);
  expect(onDecline).toHaveBeenCalledOnce();
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  ["loading", { loading: true }, true],
  ["disabled", { disabled: true }, false],
] as const)("blocks both callbacks while %s", (_state, props, busy) => {
  const onConfirm = vi.fn();
  const onDecline = vi.fn();
  renderCard({ ...props, onConfirm, onDecline });
  const confirm = screen.getByRole("button", { name: "Valider", busy });
  const decline = screen.getByRole("button", { name: "Ignorer", busy: false });
  expect(confirm).toHaveProperty("disabled", true);
  expect(decline).toHaveProperty("disabled", true);
  fireEvent.click(confirm);
  fireEvent.click(decline);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onDecline).not.toHaveBeenCalled();
});

it("shows a reason as a note and omits the note for blank text", () => {
  const reason = "Référence déjà connue, horaire différent. Vérifie avant de valider.";
  renderCard({ reason });
  expect(within(screen.getByRole("note")).getByText(reason)).toBeDefined();
  cleanup();
  renderCard({ reason: " \t\n " });
  expect(screen.queryByRole("note")).toBeNull();
});

const linked = { label: "Rendez-vous lié", title: "Dr Other Synthetic", when: "Mar. 8 déc. · 09:30" };

it("only shows the linked appointment when one is supplied", () => {
  renderCard();
  expect(screen.queryByText(linked.label)).toBeNull();
  expect(screen.queryByText(linked.title)).toBeNull();
  cleanup();
  renderCard({ linked, headingLevel: 4 });
  expect(screen.getByRole("heading", { name: confirmation.name, level: 4 })).toBeDefined();
  for (const text of Object.values(linked)) expect(screen.getByText(text)).toBeDefined();
});

it("omits blank titles, status, appointment details, captions, and unnamed actions", () => {
  const blank = " \t ";
  const { container } = renderCard({
    name: blank, subtitle: blank, status: blank, received: blank, note: blank,
    proposed: { label: blank, value: blank }, linked: { label: blank, title: blank, when: blank },
    confirmLabel: blank, declineLabel: blank,
  });
  const card = within(screen.getByRole("article"));
  expect(card.queryByRole("heading")).toBeNull();
  expect(card.queryByRole("button")).toBeNull();
  expect(screen.getByRole("article").children).toHaveLength(0);
  expect(container.querySelector("p")).toBeNull();
});

it.each([["fr", "Démo"], ["en", "Demo"]] as const)("shows exactly one tag for scripted and none for live in %s", (locale, label) => {
  renderCard({ source: "scripted" }, locale);
  const tags = screen.getByRole("article").querySelectorAll("[data-demo-tag]");
  expect(tags).toHaveLength(1);
  expect(tags[0]?.textContent).toBe(label);
  cleanup();
  renderCard({ source: "live" }, locale);
  expect(screen.getByRole("article").querySelector("[data-demo-tag]")).toBeNull();
});

it.each([
  ["fr", "Tes derniers PDF", "Résumé", "Copie envoyée", "12 nov. 2026"],
  ["en", "Your latest PDFs", "Summary", "Sent copy", "Nov 12, 2026"],
] as const)("keeps document order and checks mixed provenance in %s", (locale, label, summaryLabel, sentTitle, date) => {
  const { document, summary, send } = mixedProvenanceFixtures.pdfAndSummary;
  const items = [
    { document: { id: document.id, title: document.name, source: document.source, date }, summary: { ...summary, label: summaryLabel } },
    { document: { id: send.id, title: sentTitle, source: send.source, date } },
  ];
  const { container } = render(<LocaleProvider locale={locale}><DocumentList label={label} items={items} /></LocaleProvider>);
  const rows = within(screen.getByRole("list", { name: label })).getAllByRole("listitem");
  expect(rows.map((row) => within(row).getByRole("heading").textContent)).toEqual([document.name, sentTitle]);
  expectDemoTags(container, [document, summary, send], locale);
});

it.each([
  ["fr", "Aucun document", "Tes documents apparaîtront ici."],
  ["en", "No documents", "Your documents will appear here."],
] as const)("shows the empty state instead of the list in %s", (locale, title, description) => {
  render(<LocaleProvider locale={locale}><DocumentList label={title} items={[]} empty={{ title, description }} /></LocaleProvider>);
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.getByRole("heading", { name: title })).toBeDefined();
  expect(screen.getByText(description)).toBeDefined();
});

it("accepts an empty state without a description and otherwise renders nothing", () => {
  const { container, rerender } = render(<DocumentList label="Documents" items={[]} empty={{ title: "No documents" }} />);
  expect(screen.getByRole("heading", { name: "No documents" })).toBeDefined();
  expect(container.textContent).toBe("No documents");
  rerender(<DocumentList label="Documents" items={[]} />);
  expect(container.childElementCount).toBe(0);
});
