import { afterEach, describe, expect, test, vi } from "vitest";

type ControlledWorker = {
  emit(event: string, ...arguments_: unknown[]): boolean;
  readonly postedMessages: unknown[];
  readonly terminateCalls: number;
  finishTermination(): void;
  failTermination(): void;
};

const workerHarness = vi.hoisted<{ workers: ControlledWorker[] }>(() => ({
  workers: [],
}));

vi.mock("node:worker_threads", async () => {
  const { EventEmitter } = await import("node:events");

  class Worker extends EventEmitter {
    readonly #termination: Promise<number>;
    #resolveTermination: (code: number) => void = () => {};
    #rejectTermination: (reason: Error) => void = () => {};
    postedMessages: unknown[] = [];
    terminateCalls = 0;

    constructor() {
      super();
      this.#termination = new Promise((resolve, reject) => {
        this.#resolveTermination = resolve;
        this.#rejectTermination = reject;
      });
      workerHarness.workers.push(this);
    }

    terminate(): Promise<number> {
      this.terminateCalls += 1;
      return this.#termination;
    }

    postMessage(message: unknown): void {
      this.postedMessages.push(message);
    }

    finishTermination(): void {
      this.#resolveTermination(0);
    }

    failTermination(): void {
      this.#rejectTermination(new Error("terminate failed"));
    }
  }

  return { Worker };
});

import { InMemoryDocumentStorage, createVault, vaultLimits } from "./index.ts";
import { extractPdfText } from "./document-text.ts";

function latestWorker(): ControlledWorker {
  const worker = workerHarness.workers.at(-1);
  if (worker === undefined) {
    throw new Error("worker fixture was not created");
  }
  return worker;
}

function extractPdf() {
  return extractPdfText(
    new TextEncoder().encode("%PDF-synthetic-worker-fixture"),
  );
}

afterEach(() => {
  vi.useRealTimers();
  workerHarness.workers.length = 0;
});

describe("PDF worker lifecycle", () => {
  test("starts the extraction budget after ready and resolves after termination", async () => {
    vi.useFakeTimers();
    let resolved = false;
    const extraction = extractPdf().then((result) => {
      resolved = true;
      return result;
    });
    const worker = latestWorker();

    await vi.advanceTimersByTimeAsync(1_500);
    expect(resolved).toBe(false);

    worker.emit("online");
    await vi.advanceTimersByTimeAsync(1_500);
    expect(resolved).toBe(false);

    worker.emit("message", { kind: "ready" });
    expect(worker.postedMessages).toEqual([{ kind: "start" }]);
    await vi.advanceTimersByTimeAsync(1_499);
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(worker.terminateCalls).toBe(1);
    expect(resolved).toBe(false);

    worker.finishTermination();
    await expect(extraction).resolves.toMatchObject({
      ok: false,
      error: { code: "CONTENT_TOO_LARGE" },
    });
  });

  test("fails a worker that never reaches ready within the startup guard", async () => {
    vi.useFakeTimers();
    let resolved = false;
    const extraction = extractPdf().then((result) => {
      resolved = true;
      return result;
    });
    const worker = latestWorker();

    await vi.advanceTimersByTimeAsync(4_999);
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(worker.terminateCalls).toBe(1);
    expect(resolved).toBe(false);

    worker.finishTermination();
    await expect(extraction).resolves.toMatchObject({
      ok: false,
      error: { code: "DEPENDENCY_FAILURE" },
    });
  });

  test("rejects an extraction result sent before the ready handshake", async () => {
    const extraction = extractPdf();
    const worker = latestWorker();

    worker.emit("message", { kind: "ok", text: "Premature text." });
    expect(worker.postedMessages).toEqual([]);
    expect(worker.terminateCalls).toBe(1);

    worker.finishTermination();
    await expect(extraction).resolves.toMatchObject({
      ok: false,
      error: { code: "DEPENDENCY_FAILURE" },
    });
  });

  test("sends start after ready and resolves the ok text", async () => {
    const extraction = extractPdf();
    const worker = latestWorker();

    expect(worker.postedMessages).toEqual([]);
    worker.emit("message", { kind: "ready" });
    expect(worker.postedMessages).toEqual([{ kind: "start" }]);
    worker.emit("message", { kind: "ok", text: "Synthetic text." });
    worker.finishTermination();

    await expect(extraction).resolves.toEqual({
      ok: true,
      value: "Synthetic text.",
    });
  });

  test("ignores a late worker error after the result settled", async () => {
    const extraction = extractPdf();
    const worker = latestWorker();
    worker.emit("message", { kind: "ready" });
    worker.emit("message", { kind: "ok", text: "Synthetic text." });

    expect(() => worker.emit("error", new Error("late"))).not.toThrow();
    worker.finishTermination();

    await expect(extraction).resolves.toEqual({
      ok: true,
      value: "Synthetic text.",
    });
  });

  test("releases the slot when termination fails", async () => {
    const limit = vaultLimits.concurrentPdfExtractions;
    const failing = extractPdf();
    const failingWorker = latestWorker();
    failingWorker.emit("message", { kind: "ready" });
    failingWorker.emit("message", { kind: "ok", text: "Synthetic text." });
    failingWorker.failTermination();

    await expect(failing).resolves.toMatchObject({
      ok: false,
      error: {
        code: "DEPENDENCY_FAILURE",
        message: "PDF extraction worker could not be stopped safely.",
      },
    });

    const running = Array.from({ length: limit }, () => extractPdf());
    await expect(extractPdf()).resolves.toMatchObject({
      ok: false,
      error: { code: "PROCESSING_BUSY" },
    });
    expect(workerHarness.workers).toHaveLength(limit + 1);
    for (const worker of workerHarness.workers.slice(1)) {
      worker.emit("message", { kind: "ready" });
      worker.emit("message", { kind: "invalid" });
      worker.finishTermination();
    }
    await Promise.all(running);
  });

  test("keeps capacity occupied until the worker has terminated", async () => {
    vi.useFakeTimers();
    const first = extractPdf();
    const firstWorker = latestWorker();
    const second = extractPdf();
    const secondWorker = latestWorker();

    await expect(extractPdf()).resolves.toMatchObject({
      ok: false,
      error: { code: "PROCESSING_BUSY" },
    });

    firstWorker.emit("message", { kind: "ready" });
    firstWorker.emit("message", { kind: "ok", text: "Synthetic text." });
    expect(firstWorker.terminateCalls).toBe(1);
    await expect(extractPdf()).resolves.toMatchObject({
      ok: false,
      error: { code: "PROCESSING_BUSY" },
    });

    firstWorker.finishTermination();
    await expect(first).resolves.toEqual({
      ok: true,
      value: "Synthetic text.",
    });

    const afterTermination = extractPdf();
    const replacementWorker = latestWorker();

    secondWorker.emit("message", { kind: "ready" });
    secondWorker.emit("message", { kind: "invalid" });
    secondWorker.finishTermination();
    replacementWorker.emit("message", { kind: "ready" });
    replacementWorker.emit("message", {
      kind: "ok",
      text: "Replacement text.",
    });
    replacementWorker.finishTermination();

    await expect(second).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT" },
    });
    await expect(afterTermination).resolves.toEqual({
      ok: true,
      value: "Replacement text.",
    });
  });
});

describe("vault PDF ingestion with a controlled worker", () => {
  const provenance = { kind: "synthetic-upload", sourceId: "lifecycle" } as const;
  const pdfBytes = (suffix: string) =>
    new TextEncoder().encode(`%PDF-synthetic-${suffix}`);

  function vaultWith(id: string) {
    return createVault({
      storage: new InMemoryDocumentStorage(),
      generateId: () => id,
      now: () => new Date("2026-11-26T12:00:00.000Z"),
    });
  }

  async function finishWith(index: number, text: string): Promise<void> {
    await vi.waitFor(() => expect(workerHarness.workers.length).toBeGreaterThan(index));
    const worker = workerHarness.workers[index];
    worker?.emit("message", { kind: "ready" });
    worker?.emit("message", { kind: "ok", text });
    worker?.finishTermination();
  }

  test("returns stored PDF text from get() without starting another worker", async () => {
    const vault = vaultWith("doc_pdf");
    const stored = vault.store({
      fileName: "note.pdf",
      mimeType: "application/pdf",
      content: pdfBytes("get"),
      provenance,
    });
    await finishWith(0, "Synthetic extracted text.");
    await expect(stored).resolves.toMatchObject({
      ok: true,
      value: { extractedText: "Synthetic extracted text." },
    });
    expect(workerHarness.workers).toHaveLength(1);

    await expect(vault.get("doc_pdf")).resolves.toMatchObject({
      ok: true,
      value: { extractedText: "Synthetic extracted text." },
    });
    expect(workerHarness.workers).toHaveLength(1);
  });

  test("runs two PDF extractions and fails the third fast with PROCESSING_BUSY", async () => {
    const first = vaultWith("doc_one").store({
      fileName: "one.pdf",
      mimeType: "application/pdf",
      content: pdfBytes("one"),
      provenance,
    });
    const second = vaultWith("doc_two").store({
      fileName: "two.pdf",
      mimeType: "application/pdf",
      content: pdfBytes("two"),
      provenance,
    });
    await vi.waitFor(() => expect(workerHarness.workers).toHaveLength(
      vaultLimits.concurrentPdfExtractions,
    ));

    await expect(vaultWith("doc_three").store({
      fileName: "three.pdf",
      mimeType: "application/pdf",
      content: pdfBytes("three"),
      provenance,
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "PROCESSING_BUSY" },
    });
    expect(workerHarness.workers).toHaveLength(2);

    await finishWith(0, "First text.");
    await finishWith(1, "Second text.");
    await expect(first).resolves.toMatchObject({ ok: true });
    await expect(second).resolves.toMatchObject({ ok: true });
  });

  test("rejects an oversized PDF before any worker starts", async () => {
    const content = new Uint8Array(vaultLimits.contentBytes + 1);
    content.set(pdfBytes("large"));

    await expect(vaultWith("doc_large").store({
      fileName: "large.pdf",
      mimeType: "application/pdf",
      content,
      provenance,
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "CONTENT_TOO_LARGE", field: "content" },
    });
    expect(workerHarness.workers).toHaveLength(0);
  });

  test.each(["text/plain", "text/markdown"] as const)(
    "stores %s without starting a PDF worker",
    async (mimeType) => {
      await expect(vaultWith("doc_text").store({
        fileName: "note.txt",
        mimeType,
        content: new TextEncoder().encode("Synthetic text."),
        provenance,
      })).resolves.toMatchObject({
        ok: true,
        value: { extractedText: "Synthetic text." },
      });
      expect(workerHarness.workers).toHaveLength(0);
    },
  );
});
