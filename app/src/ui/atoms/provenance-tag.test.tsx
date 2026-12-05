// @vitest-environment happy-dom

import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, expectTypeOf, it } from "vitest";
import { LocaleProvider } from "../../i18n";
import { demoTagRequired, type Provenance } from "../../server/view-models";
import { ProvenanceTag } from "./provenance-tag";

afterEach(cleanup);

const html = (source: string, locale: "fr" | "en" = "fr") =>
  render(
    <LocaleProvider locale={locale}>
      {/* @ts-expect-error bad runtime values must still render the tag */}
      <ProvenanceTag source={source} />
    </LocaleProvider>,
  ).container.textContent;

it("has the Provenance prop type", () => {
  expectTypeOf<ComponentProps<typeof ProvenanceTag>["source"]>().toEqualTypeOf<Provenance>();
});

it("renders nothing for live", () => {
  expect(html("live")).toBe("");
});

it("renders the Demo label for scripted, following the locale", () => {
  expect(html("scripted")).toBe("Démo");
  cleanup();
  expect(html("scripted", "en")).toBe("Demo");
});

it.each(["live", "scripted", "Scripted", "Live", "", "other"])("agrees with demoTagRequired for %j", (value) => {
  expect(html(value) !== "").toBe(demoTagRequired(value));
  cleanup();
});
