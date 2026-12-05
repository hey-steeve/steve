import { describe, expect, it } from "vitest";
import { createRecipientDirectory, isSyntheticEmail, syntheticSendRecipients } from "./send-recipients.ts";

const ok = { id: "a", label: "A", email: "a@example.com" };

const at = (domain: string) => ["a", domain].join("@");

describe("isSyntheticEmail", () => {
  it.each(["example.com", "sub.test", "x.y.test", "EXAMPLE.COM"])("accepts domain %s", (domain) => {
    expect(isSyntheticEmail(at(domain))).toBe(true);
  });
  it.each(["a.b+c@example.com", "x@sub.practice.test"])("accepts %s", (email) => {
    expect(isSyntheticEmail(email)).toBe(true);
  });
  it.each(["example.com.evil.org", "example.co", "unlisted.invalid", "test", "evilexample.com"])(
    "rejects domain %s",
    (domain) => {
      expect(isSyntheticEmail(at(domain))).toBe(false);
    },
  );
  it.each([
    "test",
    "example.com",
    "",
    ["", "example.com"].join("@"),
    "a@b@example.com",
    "a@example.com@b.org",
    ["victim", "real.org", "example.com"].join("@"),
    " @example.com",
    `${["victim", "real.org"].join("@")}, a@example.com`,
    at("evil.com .test"),
    "a@..test",
    "a@example.com\n",
    "a@exa\rmple.com",
    "a b@example.com",
    ".a@example.com",
    "a.@example.com",
    "a@-x.test",
    "a@x..test",
    `${"a".repeat(250)}@example.com`,
  ])("rejects malformed %j", (email) => {
    expect(isSyntheticEmail(email)).toBe(false);
  });
  it.each([null, undefined, 5, {}, ["a@example.com"]])("rejects non-string %j", (value) => {
    expect(isSyntheticEmail(value)).toBe(false);
  });
});

describe("createRecipientDirectory", () => {
  it("resolves known ids only", () => {
    const directory = createRecipientDirectory([ok]);
    expect(directory.resolve("a")).toEqual(ok);
    expect(directory.resolve("b")).toBeUndefined();
    expect(directory.resolve(5)).toBeUndefined();
    expect(directory.resolve("toString")).toBeUndefined();
  });
  it.each([
    ["empty", []],
    ["duplicate id", [ok, ok]],
    ["blank id", [{ ...ok, id: " " }]],
    ["blank label", [{ ...ok, label: "" }]],
    ["real-looking email", [{ ...ok, email: "a@unlisted.invalid" }]],
  ])("throws on %s", (_name, list) => {
    expect(() => createRecipientDirectory(list)).toThrow(TypeError);
  });
  it("stores frozen snapshots immune to caller mutation and getters", () => {
    const plain = { id: "p", label: "P", email: "p@example.com" };
    let reads = 0;
    const tricky = {
      id: "t",
      label: "T",
      get email() {
        reads += 1;
        return reads === 1 ? "t@example.com" : "real@unlisted.invalid";
      },
    };
    const directory = createRecipientDirectory([plain, tricky]);
    plain.email = "real@unlisted.invalid";
    plain.label = "changed";
    expect(directory.resolve("p")).toEqual({ id: "p", label: "P", email: "p@example.com" });
    expect(directory.resolve("t")?.email).toBe("t@example.com");
    expect(Object.isFrozen(directory.resolve("p"))).toBe(true);
    expect(directory.list()).toEqual([
      { id: "p", label: "P" },
      { id: "t", label: "T" },
    ]);
  });
  it.each([
    ["number id", { ...ok, id: 5 }],
    ["number label", { ...ok, label: 5 }],
    ["missing email", { id: "a", label: "A" }],
  ])("throws on %s", (_name, entry) => {
    // @ts-expect-error deliberately invalid entry
    const build = () => createRecipientDirectory([entry]);
    expect(build).toThrow(TypeError);
  });
  it("lists id and label only", () => {
    expect(createRecipientDirectory([ok]).list()).toEqual([{ id: "a", label: "A" }]);
  });
  it("accepts the default list", () => {
    expect(() => createRecipientDirectory(syntheticSendRecipients)).not.toThrow();
    expect(syntheticSendRecipients.every((r) => isSyntheticEmail(r.email))).toBe(true);
  });
});
