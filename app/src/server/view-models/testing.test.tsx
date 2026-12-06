// @vitest-environment happy-dom

import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "../../i18n";
import { ProvenanceTag } from "../../ui/atoms";
import { mixedProvenanceFixtures, expectDemoTags } from "./testing";
import type { Provenance } from "./provenance";

afterEach(cleanup);

type Item = { id: string; source: Provenance };
type Mode = "ok" | "always" | "never" | "live-tagged";
const Demo = () => <ProvenanceTag source="scripted" />;

function Screen({ items, mode }: { items: readonly Item[]; mode: Mode }) {
  return (
    <>
      {items.map((item) => (
        <div key={item.id} data-item-id={item.id}>
          {item.id}
          {mode === "ok" && <ProvenanceTag source={item.source} />}
          {mode === "always" && <Demo />}
          {mode === "never" && null}
          {mode === "live-tagged" && (item.source === "scripted" || item.id.endsWith("1") ? <Demo /> : null)}
        </div>
      ))}
    </>
  );
}

const { directoryAndCall: a, pdfAndSummary: b } = mixedProvenanceFixtures;
const scenarios: [string, Item[]][] = [
  ["directoryAndCall", [...a.directory, a.call]],
  ["pdfAndSummary", [b.document, b.summary, b.send]],
];

const wrap = (node: ReactNode, locale: "fr" | "en" = "fr") => <LocaleProvider locale={locale}>{node}</LocaleProvider>;

describe.each(scenarios)("%s", (_name, items) => {
  it("is mixed", () => {
    expect(new Set(items.map((i) => i.source)).size).toBe(2);
  });
  it("passes for a compliant screen in fr and en", () => {
    const fr = render(wrap(<Screen items={items} mode="ok" />));
    expectDemoTags(fr.container, items);
    fr.unmount();
    const en = render(wrap(<Screen items={items} mode="ok" />, "en"));
    expectDemoTags(en.container, items, "en");
  });
  it.each(["always", "never"] as const)("rejects a screen with mode %s", (mode) => {
    const { container } = render(wrap(<Screen items={items} mode={mode} />));
    expect(() => expectDemoTags(container, items)).toThrow(/Item "/);
  });
  it("rejects a missing container", () => {
    const { container } = render(<div />);
    expect(() => expectDemoTags(container, items)).toThrow(/no \[data-item-id\]/);
  });
});

it("rejects a tag on a live item, naming it", () => {
  const items = [a.directory[0], a.call];
  const { container } = render(
    wrap(<Screen items={items} mode="live-tagged" />),
  );
  expect(() => expectDemoTags(container, items)).toThrow(`Item "${a.directory[0].id}" is live`);
});

it("rejects a forgotten tag on a scripted item, naming it", () => {
  const items = [a.directory[0], a.call];
  const { container } = render(wrap(<Screen items={items} mode="never" />));
  expect(() => expectDemoTags(container, items)).toThrow(`Item "${a.call.id}" is scripted`);
});

it("rejects the wrong locale label", () => {
  const items = [a.call];
  const { container } = render(wrap(<Screen items={items} mode="ok" />, "en"));
  expect(() => expectDemoTags(container, items, "fr")).toThrow();
});

it.each([["fr", "Démo.pdf"], ["en", "Demo.pdf"]] as const)("accepts an untagged live filename containing the label in %s", (locale, title) => {
  const { container } = render(<div data-item-id={b.document.id}>{title}</div>);
  expectDemoTags(container, [b.document], locale);
});

it.each([["fr", "Démo.pdf"], ["en", "Demo.pdf"]] as const)("rejects an untagged scripted filename containing the label in %s", (locale, title) => {
  const { container } = render(<div data-item-id={b.send.id}>{title}</div>);
  expect(() => expectDemoTags(container, [b.send], locale)).toThrow(`Item "${b.send.id}" is scripted`);
});
