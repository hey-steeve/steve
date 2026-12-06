/** Server only. Test helpers for screens that consume view-models. Import from tests only. */
import { catalogs, type Locale } from "../../i18n";
import { callItem, directoryResult, documentContent, sendItem, summaryItem } from "./items";
import { demoTagRequired, type Provenance } from "./provenance";

export const mixedProvenanceFixtures = {
  directoryAndCall: {
    directory: [directoryResult("dir-1", "Dr Synthetic One"), directoryResult("dir-2", "Dr Synthetic Two")],
    call: callItem("call-1", "Synthetic call"),
  },
  pdfAndSummary: {
    document: documentContent("doc-1", "synthetic.pdf"),
    summary: summaryItem("sum-1", "doc-1", "Synthetic summary"),
    send: sendItem("send-1", "doc-1"),
  },
} as const;

/**
 * Convention: each rendered item container carries `data-item-id`.
 * Asserts the Demo label is inside the container iff the item is scripted.
 */
export function expectDemoTags(
  root: HTMLElement,
  items: readonly { id: string; source: Provenance }[],
  locale: Locale = "fr",
): void {
  const label = catalogs[locale]["demo.tag"];
  for (const item of items) {
    const container = Array.from(root.querySelectorAll("[data-item-id]")).find(
      (el) => el.getAttribute("data-item-id") === item.id,
    );
    if (container === undefined) throw new Error(`Item "${item.id}": no [data-item-id] container rendered`);
    const tag = container.querySelector("[data-demo-tag]");
    const required = demoTagRequired(item);
    if (required && tag?.textContent !== label) throw new Error(`Item "${item.id}" is scripted but has no "${label}" tag`);
    if (!required && tag) throw new Error(`Item "${item.id}" is live but shows the "${label}" tag`);
  }
}
