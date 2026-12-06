import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createTranslator } from "../i18n";
import type { HomeData } from "./home-data";

export const homeAppointment = {
  id: "synthetic-visit",
  practitionerName: "Dr Laura Meunier",
  startsAt: "2026-12-08T08:30:00Z",
  endsAt: "2026-12-08T09:00:00Z",
  location: { kind: "physical", address: "12 rue des Tilleuls, Lyon" },
  source: "scripted",
} as const;

export const homeFixture: HomeData = {
  today: "2026-12-07",
  week: { status: "ok", count: 2 },
  next: { status: "ok", appointment: homeAppointment },
  documents: { status: "ok", count: 3 },
  inbox: { status: "ok", count: 1 },
};

export const homeTestProps = { data: homeFixture, firstName: "Peter", locale: "fr", t: createTranslator("fr") } as const;

export const homeStyles = [
  "./globals.css",
  "../ui/atoms/atoms.css",
  "../ui/molecules/molecules.css",
  "../ui/organisms/organisms.css",
  "../ui/templates/templates.css",
].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");

it("provides non-zero counts for week, documents and inbox", () => {
  expect([homeFixture.week, homeFixture.documents, homeFixture.inbox]).toEqual([
    { status: "ok", count: 2 },
    { status: "ok", count: 3 },
    { status: "ok", count: 1 },
  ]);
});
