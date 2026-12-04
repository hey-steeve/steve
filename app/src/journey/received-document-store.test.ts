import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFileReceivedDocumentStore, maxReceivedMessages, ReceivedDocumentsFullError } from "./received-document-store.ts";
import type { ReceivedMessageRecord } from "./received-document-store.ts";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "received-store-"));
  path = join(dir, "received-documents.json");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const record = (id = "msg-1", bytes = new Uint8Array([0, 1, 2, 254, 255])): ReceivedMessageRecord => ({
  providerMessageId: id,
  documents: [{ attachmentId: "att-1", fileName: "a.txt", mimeType: "text/plain", bytes }],
});
const stored = (extra: Record<string, unknown> = {}, docExtra: Record<string, unknown> = {}) => ({
  providerMessageId: "msg-1",
  documents: [{ attachmentId: "att-1", fileName: "a.txt", mimeType: "text/plain", bytes: "AQI=", ...docExtra }],
  ...extra,
});

describe("received document store", () => {
  it("round trips bytes as base64 and returns fresh copies", () => {
    const store = createFileReceivedDocumentStore({ path });
    expect(store.get("msg-1")).toBeUndefined();
    expect(store.count()).toBe(0);
    expect(store.add(record())).toBe("added");
    expect(store.add(record())).toBe("exists");
    expect(JSON.parse(readFileSync(path, "utf8"))[0].documents[0].bytes).toBe("AAEC/v8=");
    const read = store.get("msg-1");
    expect(read).toEqual(record());
    expect(read?.documents[0]?.bytes).toBeInstanceOf(Uint8Array);
    expect(store.count()).toBe(1);
    expect(store.remove("other")).toBe("not-found");
    expect(store.remove("msg-1")).toBe("removed");
    expect(store.count()).toBe(0);
  });

  it("fails closed on a corrupt file", () => {
    const store = createFileReceivedDocumentStore({ path });
    const cases: [string, string][] = [
      ["bad json", "{nope"],
      ["not an array", "{}"],
      ["bad base64 chars", JSON.stringify([stored({}, { bytes: "!!!!" })])],
      ["non canonical base64", JSON.stringify([stored({}, { bytes: "AQJ=" })])],
      ["unpadded base64", JSON.stringify([stored({}, { bytes: "AQI" })])],
      ["empty bytes", JSON.stringify([stored({}, { bytes: "" })])],
      ["unknown key", JSON.stringify([stored({ extra: 1 })])],
      ["unknown document key", JSON.stringify([stored({}, { extra: 1 })])],
      ["duplicate id", JSON.stringify([stored(), stored()])],
      ["__proto__ key", `[{"providerMessageId":"msg-1","documents":[{"attachmentId":"a","fileName":"a","mimeType":"text/plain","bytes":"AQI="}],"__proto__":{}}]`],
      ["no documents", JSON.stringify([{ providerMessageId: "msg-1", documents: [] }])],
      ["too many documents", JSON.stringify([{ providerMessageId: "msg-1", documents: Array.from({ length: 11 }, () => stored().documents[0]) }])],
      ["long id", JSON.stringify([stored({ providerMessageId: "x".repeat(201) })])],
      ["too many records", JSON.stringify(Array.from({ length: maxReceivedMessages + 1 }, (_, i) => stored({ providerMessageId: `m${i}` })))],
    ];
    for (const [name, content] of cases) {
      writeFileSync(path, content);
      expect(() => store.get("msg-1"), name).toThrow();
      expect(() => store.count(), name).toThrow();
      expect(() => store.add(record("other")), name).toThrow();
    }
  });

  it("throws at the cap", () => {
    const store = createFileReceivedDocumentStore({ path });
    for (let i = 0; i < maxReceivedMessages; i += 1) store.add(record(`m${i}`));
    expect(() => store.add(record("one-more"))).toThrow(ReceivedDocumentsFullError);
    expect(store.add(record("m0"))).toBe("exists");
    expect(store.count()).toBe(maxReceivedMessages);
  });
});
