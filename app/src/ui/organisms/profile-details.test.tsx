// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { ProfileDetails } from "./profile-details";

afterEach(cleanup);

it("labels the profile sections, exposes the current language and delegates locale and preference removal", () => {
  const remove = vi.fn();
  const changeLocale = vi.fn();
  render(
    <LocaleProvider locale="en">
      <ProfileDetails
        identity={{ givenName: "Peter", familyName: "Parker", ageYears: 32, children: [] }}
        planLabel="Free account"
        source="scripted"
        preferences={["After work"]}
        onRemovePreference={remove}
        onLocaleChange={changeLocale}
      />
    </LocaleProvider>,
  );
  expect(within(screen.getByRole("region", { name: "Patient identity" })).getByText("Demo")).toBeDefined();
  expect(within(screen.getByRole("region", { name: "Family" })).getByText("No family members listed.")).toBeDefined();
  const preferences = within(screen.getByRole("region", { name: "Preferences" }));
  const control = preferences.getByRole("combobox", { name: "Interface language" });
  expect(within(control).getByRole("option", { name: "English", selected: true })).toBeDefined();
  fireEvent.change(control, { target: { value: "fr" } });
  expect(changeLocale).toHaveBeenCalledWith("fr");

  fireEvent.click(preferences.getByRole("button", { name: "Remove After work" }));
  expect(remove).toHaveBeenCalledWith("After work");
});
