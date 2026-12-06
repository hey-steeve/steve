import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { allowedCopy } from "./eslint/no-hardcoded-ui-copy.js";

const app = resolve(import.meta.dirname, "../app/src");

it("keeps emergency copy and numbers out of the organisms and gallery demo", () => {
  const files = readdirSync(join(app, "ui/organisms"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  files.push(join(app, "app/ui/chat-organism-demos.tsx"));

  for (const file of files) {
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/tel:|\bCall\b|\b(?:15|3114)\b/);
    expect(source, file).not.toMatch(/emergency/i);
  }
});

it("pins the only copy exemption and the exact chat label", () => {
  expect(allowedCopy).toEqual([{ path: "app/src/app/chat/chat-page.tsx", text: "Call" }]);
  const chat = readFileSync(join(app, "app/chat/chat-page.tsx"), "utf8");
  expect(chat.split("\n")).toContain("          Call {number}");
});
