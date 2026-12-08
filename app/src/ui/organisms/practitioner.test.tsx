// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createTranslator } from "../../i18n";
import { bookingSearchLabels } from "../../i18n/booking-search";
import { BookingCallButton, PractitionerDetail, PractitionerSearch } from "./index";

afterEach(cleanup);

it("serializes the prefilled search fields and keeps leading zeroes in the postcode", () => {
  render(<PractitionerSearch action="/booking" values={{ specialty: "généraliste", postalCode: "01000" }}
    labels={bookingSearchLabels(createTranslator("en"))} />);
  const form = screen.getByRole("search");
  if (!(form instanceof HTMLFormElement)) throw new Error("Missing search form");
  const postcode = within(form).getByRole("textbox", { name: "Postcode" });
  expect(postcode.getAttribute("inputmode")).toBe("numeric");
  expect(postcode.hasAttribute("required")).toBe(true);
  expect(Object.fromEntries(new FormData(form))).toEqual({
    specialty: "généraliste", postalCode: "01000", maxDistanceKm: "", conventionnement: "",
  });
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

it("keeps the booking call button inert while pending and live otherwise", () => {
  const onClick = vi.fn();
  const { rerender } = render(<BookingCallButton label="Call" onClick={onClick} pending />);
  const pendingButton = screen.getByRole("button", { name: /Call/ });
  expect(pendingButton.hasAttribute("disabled")).toBe(true);
  fireEvent.click(pendingButton);
  expect(onClick).not.toHaveBeenCalled();
  rerender(<BookingCallButton label="Call" onClick={onClick} />);
  const idle = screen.getByRole("button", { name: "Call" });
  expect(idle.hasAttribute("disabled")).toBe(false);
  fireEvent.click(idle);
  expect(onClick).toHaveBeenCalledTimes(1);
});
