import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { clientViolations } from "../demo/client-boundary.test";

const dir = dirname(fileURLToPath(import.meta.url));
const modules = readdirSync(dir).filter((name) => /\.tsx?$/.test(name));
const isClient = (text: string) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(text);

it("has modules to scan", () => {
  expect(modules.length).toBeGreaterThan(0);
});

it.each(modules)("%s is not a use client module", (name) => {
  expect(isClient(readFileSync(join(dir, name), "utf8"))).toBe(false);
});

it("detects a use client module", () => {
  expect(isClient('"use client";\nexport const x = 1;')).toBe(true);
  expect(isClient('/** doc */\n"use client";')).toBe(true);
  expect(isClient("export const x = 1;")).toBe(false);
});

it("flags view-models imports from client code", () => {
  expect(clientViolations('"use client";\nimport "../server/view-models";')).toEqual(["../server/view-models"]);
});
