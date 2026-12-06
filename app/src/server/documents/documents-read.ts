/** Server only. Reads the Documents list and detail from the demo runtime. */
import type { ReadDocumentResult, ReceivedItem } from "../../journey/runtime.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { documentContent, summaryItem } from "../view-models/index.ts";
import type { DocumentContentItem, SummaryItem } from "../view-models/index.ts";

const SUMMARY_LIMIT = 20;
export const ID_LIMIT = 64;

export type ReceivedDocumentsRead = { readonly status: "ok"; readonly items: readonly ReceivedItem[] } | { readonly status: "error" };

/** The single Vault list read. Home counts it, Documents lists it. */
export async function readReceivedDocuments(demo: DemoRuntime): Promise<ReceivedDocumentsRead> {
  try {
    const result = await demo.read((runtime) => runtime.receivedDocuments());
    return result.status === "ok" ? { status: "ok", items: result.items } : { status: "error" };
  } catch {
    return { status: "error" };
  }
}

export type DocumentListRow = {
  readonly document: DocumentContentItem;
  readonly storedAt: string;
  readonly summary: SummaryItem | null;
};
export type DocumentListRead = { readonly status: "ok"; readonly count: number; readonly items: readonly DocumentListRow[] } | { readonly status: "error" };

const summaryOf = (id: string, result: ReadDocumentResult): SummaryItem | null =>
  result.status === "ok" && result.summary.status === "ok" ? summaryItem(`summary-${id}`, id, result.summary.assertions.join(" ")) : null;

export async function readDocumentList(demo: DemoRuntime): Promise<DocumentListRead> {
  const received = await readReceivedDocuments(demo);
  if (received.status === "error") return received;
  try {
    const read = await demo.read((runtime) =>
      Promise.all(received.items.slice(0, SUMMARY_LIMIT).map((item) => runtime.readDocument(item.documentId))),
    );
    const items = received.items.map((item, index): DocumentListRow => {
      const result = read[index];
      return {
        document: documentContent(item.documentId, item.title ?? item.fileName),
        storedAt: item.storedAt,
        summary: result === undefined ? null : summaryOf(item.documentId, result),
      };
    });
    return { status: "ok", count: items.length, items };
  } catch {
    return { status: "error" };
  }
}

export type DocumentDetail = {
  readonly document: DocumentContentItem & { readonly fileName: string; readonly storedAt: string; readonly sizeBytes: number; readonly text: string };
  readonly summary: SummaryItem | null;
};
export type DocumentDetailRead = ({ readonly status: "ok" } & DocumentDetail) | { readonly status: "not-found" } | { readonly status: "error" };

export async function readDocumentDetail(demo: DemoRuntime, id: unknown): Promise<DocumentDetailRead> {
  if (typeof id !== "string" || id.length === 0 || id.length > ID_LIMIT) return { status: "not-found" };
  try {
    const result = await demo.read((runtime) => runtime.readDocument(id));
    if (result.status === "not-found") return result;
    if (result.status === "error") return { status: "error" };
    const { document } = result;
    return {
      status: "ok",
      document: {
        ...documentContent(document.documentId, document.title ?? document.fileName),
        fileName: document.fileName,
        storedAt: document.storedAt,
        sizeBytes: document.sizeBytes,
        text: document.text,
      },
      summary: summaryOf(id, result),
    };
  } catch {
    return { status: "error" };
  }
}
