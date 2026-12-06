// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PractitionerDetail, PractitionerSearch } from "./index";

afterEach(cleanup);

it("serializes the prefilled search fields and keeps leading zeroes in the postcode", () => {
  render(<PractitionerSearch action="/booking" values={{ specialty: "généraliste", postalCode: "01000" }}
    labels={{ specialty: "Specialty", example: "e.g. généraliste", postalCode: "Postcode", submit: "Search" }} />);
  const form = screen.getByRole("search");
  if (!(form instanceof HTMLFormElement)) throw new Error("Missing search form");
  const postcode = within(form).getByRole("textbox", { name: "Postcode" });
  expect(postcode.getAttribute("inputmode")).toBe("numeric");
  expect(postcode.hasAttribute("required")).toBe(true);
  expect(Object.fromEntries(new FormData(form))).toEqual({ specialty: "généraliste", postalCode: "01000" });
});

it("shows a clean address when the street and phone are unavailable", () => {
  render(<PractitionerDetail item={{
    id: "10000000001", name: "Camille Lunéval", specialty: "Médecine générale", location: "75011 Paris", source: "live",
  }} sector="Secteur non renseigné" />);
  const card = within(screen.getByRole("article"));
  expect(card.getByText("75011 Paris")).toBeDefined();
  expect(card.getByText("Secteur non renseigné")).toBeDefined();
  expect(card.queryByText("Démo")).toBeNull();
});
