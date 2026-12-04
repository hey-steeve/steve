import { describe, expect, it } from "vitest";
import { digestContent } from "./content-digest.ts";

const encoder = new TextEncoder();

describe("digestContent", () => {
  it("hashes the empty input with SHA-256", async () => {
    expect(await digestContent(new Uint8Array())).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("hashes UTF-8 text with SHA-256", async () => {
    expect(await digestContent(encoder.encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("gives the same digest for the same bytes", async () => {
    const first = await digestContent(encoder.encode("synthetic note"));
    const second = await digestContent(encoder.encode("synthetic note"));
    expect(first).toBe(second);
  });

  it("gives different digests for different bytes", async () => {
    const first = await digestContent(encoder.encode("synthetic note a"));
    const second = await digestContent(encoder.encode("synthetic note b"));
    expect(first).not.toBe(second);
  });

  it("does not modify the input", async () => {
    const input = encoder.encode("synthetic note");
    const before = Array.from(input);
    await digestContent(input);
    expect(Array.from(input)).toEqual(before);
  });
});
