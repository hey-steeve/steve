// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Children, isValidElement, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { createTranslator } from "../../i18n/translate";
import * as atoms from "../../ui/atoms";
import * as molecules from "../../ui/molecules";
import * as organisms from "../../ui/organisms";
import * as templates from "../../ui/templates";
import { MoleculeDemos } from "./molecule-demos";
import GalleryPage, { dynamic } from "./page";

vi.mock("./molecule-demos", { spy: true });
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

it("shows every export of the four UI layers", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const gallery = await GalleryPage();
  render(gallery);
  const demos = vi.mocked(MoleculeDemos).mock.results.flatMap((result) =>
    result.type === "return" ? [result.value] : []);
  expect(missingGalleryExports({ atoms, molecules, organisms, templates }, [gallery, ...demos])).toEqual([]);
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
