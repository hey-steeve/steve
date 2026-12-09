// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Children, isValidElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { createTranslator } from "../../i18n/translate";
import * as atoms from "../../ui/atoms";
import * as molecules from "../../ui/molecules";
import * as organisms from "../../ui/organisms";
import * as templates from "../../ui/templates";
import { BookingHealthDemos } from "./booking-health-demos";
import { ChatOrganismDemos } from "./chat-organism-demos";
import { ConfirmationDocumentsDemos } from "./confirmation-documents-demos";
import { MoleculeDemos } from "./molecule-demos";
import { OrganismDemos } from "./organism-demos";
import GalleryPage, { dynamic } from "./page";
import { TemplateDemos } from "./template-demos";

vi.mock("./molecule-demos", { spy: true });
vi.mock("./organism-demos", { spy: true });
vi.mock("./confirmation-documents-demos", { spy: true });
vi.mock("./chat-organism-demos", { spy: true });
vi.mock("./booking-health-demos", { spy: true });
vi.mock("./template-demos", { spy: true });
vi.mock("../../i18n/server", () => ({ getT: async () => createTranslator("fr") }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("Gallery not found"); },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function missingGalleryExports(
  layers: Record<string, Record<string, unknown>>,
  gallery: ReactNode,
): string[] {
  const examples = new Map<string, ReactNode>();

  function visit(children: ReactNode) {
    Children.forEach(children, (child) => {
      if (!isValidElement<{ children?: ReactNode; "data-ui-preview"?: string }>(child)) return;
      const name = child.props["data-ui-preview"];
      if (name) examples.set(name, child.props.children);
      visit(child.props.children);
    });
  }

  visit(gallery);
  return Object.entries(layers).flatMap(([layer, exports]) =>
    Object.entries(exports).flatMap(([name, component]) => {
      const path = `${layer}/${name}`;
      const isShown = Children.toArray(examples.get(path)).some((child) =>
        isValidElement(child) && child.type === component);
      return isShown ? [] : [path];
    }));
}

it("shows every previewable export of the four UI layers", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const gallery = await GalleryPage();
  const { container } = render(gallery);
  const demos = [MoleculeDemos, OrganismDemos, ConfirmationDocumentsDemos, ChatOrganismDemos, TemplateDemos, BookingHealthDemos].flatMap((preview) =>
    vi.mocked(preview).mock.results.flatMap((result) => result.type === "return" ? [result.value] : []));
  // The root layout already renders ThemeStyle on the gallery route.
  const previewTemplates = Object.fromEntries(Object.entries(templates).filter(([name]) => name !== "ThemeStyle"));
  expect(missingGalleryExports({ atoms, molecules, organisms, templates: previewTemplates }, [gallery, ...demos])).toEqual([]);
  expect(container.querySelectorAll('[data-ui-preview="organisms/ProfileEditor"]')).toHaveLength(1);
  expect(screen.queryByRole("img", { name: "Utilisateur" })).toBeNull();
  expect(screen.getByRole("img", { name: "Trophée" })).toBeDefined();
  expect(screen.getByRole("img", { name: "Cloche" })).toBeDefined();
  expect(screen.getByRole("img", { name: "Horloge" })).toBeDefined();
  expect(screen.getByRole("img", { name: "Information" })).toBeDefined();
  const t = createTranslator("fr");
  for (const icon of ["mic", "mic-off", "transcript", "plus"] as const) {
    expect(screen.getByRole("img", { name: t(`gallery.icon.${icon}`) })).toBeDefined();
  }
});

it("previews the reason state in the inbox and three PDFs with the documents tab active", () => {
  const { container } = render(<LocaleProvider locale="fr"><ConfirmationDocumentsDemos /></LocaleProvider>);
  const inbox = container.querySelector<HTMLElement>('[data-ui-preview="compositions/confirmations"]');
  const documents = container.querySelector<HTMLElement>('[data-ui-preview="compositions/documents"]');
  expect(inbox).not.toBeNull();
  expect(documents).not.toBeNull();
  if (!inbox || !documents) return;
  expect(within(inbox).getByRole("heading", { name: "Boîte de réception" })).toBeDefined();
  expect(within(inbox).getByRole("note")).toBeDefined();
  expect(within(inbox).queryByRole("link", { current: "page" })).toBeNull();
  const list = within(documents).getByRole("list", { name: "Tes derniers PDF" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  expect(within(documents).getByRole("link", { name: "Documents", current: "page" })).toBeDefined();
});

it("shows the assembled chat and the individual chat states", () => {
  const t = createTranslator("fr");
  render(<LocaleProvider locale="fr"><ChatOrganismDemos /></LocaleProvider>);

  const frame = screen.getByRole("region", { name: t("gallery.chat.composition") });
  const chat = within(frame);
  expect(frame.id).toBe("chat");
  expect(chat.getByRole("group", { name: t("gallery.chat.controls") })).toBe(frame.firstElementChild);
  expect(chat.getByRole("list", { name: t("gallery.chat.transcript") })).toBe(frame.children[1]);
  expect(chat.getByRole("textbox", { name: t("gallery.chat.message") }).closest(".ui-composer")).toBe(frame.lastElementChild);
  expect(chat.getByText(t("gallery.chat.footer"))).toBeDefined();

  expect(screen.getByRole("button", { name: t("gallery.chat.stopDictation"), pressed: true })).toBeDefined();
  expect(screen.getByRole("button", { name: t("gallery.chat.mute"), pressed: true })).toBeDefined();
  expect(screen.getByRole("button", { name: t("gallery.chat.showTranscript"), pressed: true })).toBeDefined();
  expect(screen.getByText(t("gallery.chat.connecting"))).toBeDefined();
});

it("previews every selection state and the assembled shell", () => {
  render(<LocaleProvider locale="fr"><OrganismDemos /></LocaleProvider>);
  const navs = screen.getAllByRole("navigation", { name: "Navigation principale" });
  expect(navs.map((nav) => within(nav).queryByRole("link", { current: "page" })?.getAttribute("href"))).toEqual([
    "#shell", "#shell-agenda", "#gallery-nav-steve", "#gallery-nav-documents", "#gallery-nav-challenges", undefined, "#shell", "#agenda",
  ]);
  expect(screen.getAllByRole("heading", { name: "Bonjour Camille" })).toHaveLength(3);
  const sheet = within(screen.getByRole("region", { name: "Prochain rendez-vous" }));
  expect(sheet.getByRole("heading", { name: "Prochain rendez-vous" })).toBeDefined();
  expect(sheet.getByText("Documents")).toBeDefined();
  expect(sheet.getByText("Boîte de réception")).toBeDefined();
  expect(sheet.getByRole("link", { name: "Prendre rendez-vous Steve appelle pour toi" })).toBeDefined();
});

it.each([
  ["fr", "Mar. 8", "Rechercher", "Reçu", "Effacer la recherche"],
  ["en", "Tue 8", "Search", "Receipt", "Clear search"],
] as const)("shows working day and search demos in %s", (locale, day, search, value, clear) => {
  render(<LocaleProvider locale={locale}><MoleculeDemos /></LocaleProvider>);
  fireEvent.click(screen.getByRole("button", { name: day, pressed: false }));
  expect(screen.getByRole("button", { name: day, pressed: true })).toBeDefined();

  const inputs = screen.getAllByRole("searchbox", { name: search });
  expect(inputs.map((input) => input.getAttribute("value"))).toEqual(["", value]);
  fireEvent.click(screen.getByRole("button", { name: clear }));
  expect(inputs.map((input) => input.getAttribute("value"))).toEqual(["", ""]);
});

it("reports a synthetic unshown export in each layer", () => {
  const Shown = () => null;
  const Missing = () => null;
  const layers = {
    atoms: { Shown, Alias: Shown, Missing },
    molecules: { Missing },
    organisms: { Missing },
    templates: { Missing },
  };

  const gallery = <div data-ui-preview="atoms/Shown"><Shown /></div>;
  expect(missingGalleryExports(layers, gallery)).toEqual([
    "atoms/Alias", "atoms/Missing", "molecules/Missing", "organisms/Missing", "templates/Missing",
  ]);
});

it.each([undefined, "", "0", "true", " 1 "])("rejects the production gallery flag %j", async (flag) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("STEVE_UI_GALLERY", flag);
  await expect(GalleryPage()).rejects.toThrow("Gallery not found");
});

it("opens in development without the flag", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("STEVE_UI_GALLERY", undefined);
  await expect(GalleryPage()).resolves.toBeDefined();
});

it.each(["production", "test"])("rechecks the exact gallery opt-in on each %s request", async (mode) => {
  expect(dynamic).toBe("force-dynamic");
  vi.stubEnv("NODE_ENV", mode);
  vi.stubEnv("STEVE_UI_GALLERY", " 1 ");
  await expect(GalleryPage()).rejects.toThrow("Gallery not found");
  vi.stubEnv("STEVE_UI_GALLERY", "1");
  await expect(GalleryPage()).resolves.toBeDefined();
  vi.stubEnv("STEVE_UI_GALLERY", undefined);
  await expect(GalleryPage()).rejects.toThrow("Gallery not found");
});

it.each([
  ["fr", "Agenda", "Rendez-vous de la semaine", "Semaine du 7 décembre", "Lundi 7 décembre, aucun rendez-vous",
    "Mardi 8 décembre, 1 rendez-vous", "Mardi 8 décembre", "Jeudi 10 décembre", "Démo", "09:30", "14:15"],
  ["en", "Calendar", "Appointments this week", "Week of December 7", "Monday, December 7, no appointments",
    "Tuesday, December 8, 1 appointment", "Tuesday, December 8", "Thursday, December 10", "Demo", "9:30 AM", "2:15 PM"],
] as const)("shows selection states and the localized agenda composition in %s",
  (locale, agenda, appointments, week, monday, tuesday, firstDate, secondDate, tag, firstTime, secondTime) => {
    const { container } = render(<LocaleProvider locale={locale}><OrganismDemos /></LocaleProvider>);
    const t = createTranslator(locale);
    const doctor = t("gallery.agenda.doctor");
    const dentist = t("gallery.agenda.dentist");
    const frame = container.querySelector<HTMLElement>("#agenda");
    if (!frame) throw new Error("Missing agenda composition");
    const composition = within(frame);
    expect(composition.getByRole("heading", { name: agenda })).toBeDefined();
    expect(composition.getByRole("link", { name: agenda, current: "page" })).toBeDefined();
    const days = within(composition.getByRole("list", { name: week }));
    expect(days.getByRole("button", { name: monday, pressed: true })).toBeDefined();
    expect(days.getByRole("button", { name: tuesday, pressed: false }).querySelector(".ui-day-chip__dot")).not.toBeNull();

    const sheet = within(composition.getByRole("region", { name: appointments }));
    expect(sheet.getAllByRole("heading")).toEqual([
      sheet.getByRole("heading", { name: appointments, level: 3 }),
      sheet.getByRole("heading", { name: firstDate, level: 4 }),
      sheet.getByRole("heading", { name: doctor, level: 5 }),
      sheet.getByRole("heading", { name: secondDate, level: 4 }),
      sheet.getByRole("heading", { name: dentist, level: 5 }),
    ]);
    expect(sheet.getAllByRole("article").map((article) => article.querySelector(".ui-tag--demo")?.textContent)).toEqual([tag, undefined]);
    expect(sheet.getByText(firstTime)).toBeDefined();
    expect(sheet.getByText(secondTime)).toBeDefined();

    const appointmentPreviews = container.querySelector<HTMLElement>('[data-ui-preview="organisms/AppointmentList"]');
    if (!appointmentPreviews) throw new Error("Missing appointment list previews");
    const previews = within(appointmentPreviews);
    expect(previews.getAllByRole("heading")).toEqual([
      previews.getByRole("heading", { name: firstDate, level: 3 }),
      previews.getByRole("heading", { name: doctor, level: 4 }),
      previews.getByRole("heading", { name: secondDate, level: 3 }),
      previews.getByRole("heading", { name: dentist, level: 4 }),
      previews.getByRole("heading", { name: t("gallery.agenda.card"), level: 3 }),
      previews.getByRole("heading", { name: t("gallery.agenda.empty.title"), level: 4 }),
    ]);

    const [selectable, unselected] = screen.getAllByRole("list", { name: week });
    if (!selectable || !unselected) throw new Error("Missing week selection previews");
    expect(within(unselected).queryByRole("button", { pressed: true })).toBeNull();
    fireEvent.click(within(selectable).getByRole("button", { name: tuesday, pressed: false }));
    expect(within(selectable).getByRole("button", { name: tuesday, pressed: true })).toBeDefined();
  },
);
