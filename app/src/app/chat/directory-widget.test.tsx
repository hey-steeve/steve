// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoPractitioners } from "../../chat/demo-practitioners";
import { LocaleProvider } from "../../i18n";
import { DirectoryWidget } from "./directory-widget";

afterEach(cleanup);

it.each([false, true])("shows the directory and protects contact details with demo=%s", (demo) => {
  const [fixture] = demoPractitioners;
  if (!fixture?.phone) throw new Error("Missing synthetic practitioner with a phone number");
  const practitioner = { ...fixture, rpps: "synthetic/+?", distanceKm: 1.25 };
  render(
    <LocaleProvider locale="en">
      <DirectoryWidget filters={{ specialty: "General practice", postalCode: "75011", conventionnement: "secteur-2-optam" }}
        practitioners={[practitioner]} demo={demo} />
    </LocaleProvider>,
  );
  const region = screen.getByRole("region", { name: "Search results" });
  expect(within(region).getByText("75011 · Sector 2 OPTAM")).toBeTruthy();
  const details = within(region).getByRole("listitem").querySelector("details");
  expect(details?.querySelector("summary")?.textContent).toContain("Paris · 1.3 km · Sector 1");
  expect(details?.querySelector("a")?.getAttribute("href")).toBe("/booking?practitioner=synthetic%2F%2B%3F");
  expect(details?.textContent?.includes(fixture.phone)).toBe(!demo);
  expect(Boolean(screen.queryByText("Source: Annuaire Santé"))).toBe(!demo);
  expect(within(region).queryByRole("button", { name: "Refine the search" })).toBeNull();
});

it("localizes directory details in French", () => {
  const [fixture] = demoPractitioners;
  if (!fixture) throw new Error("Missing synthetic practitioner");
  const practitioner = { ...fixture, conventionnement: "secteur-2-optam", distanceKm: 1.25 } as const;
  render(
    <LocaleProvider locale="fr">
      <DirectoryWidget filters={{ specialty: "Médecine générale", postalCode: "75011", conventionnement: "secteur-2-optam" }}
        practitioners={[practitioner]} demo={false} />
    </LocaleProvider>,
  );
  const region = screen.getByRole("region", { name: "Résultats de la recherche" });
  expect(within(region).getByText("75011 · Secteur 2 OPTAM")).toBeTruthy();
  expect(within(region).getByText("Paris · 1,3 km · Secteur 2 OPTAM")).toBeTruthy();
  within(region).getByRole("listitem").querySelector("details")?.setAttribute("open", "");
  expect(within(region).getByRole("link", { name: "Prendre rendez-vous" })).toBeTruthy();
  expect(screen.getByText("Données : Annuaire Santé")).toBeTruthy();
});

it("calls onRefine when the localized button is clicked", () => {
  const onRefine = vi.fn();
  render(
    <LocaleProvider locale="fr">
      <DirectoryWidget filters={{ specialty: "Médecine générale", postalCode: "75011" }}
        practitioners={[]} demo={false} onRefine={onRefine} />
    </LocaleProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Affiner la recherche" }));
  expect(onRefine).toHaveBeenCalledTimes(1);
});
