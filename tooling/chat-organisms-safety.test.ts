import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { allowedCopy } from "./eslint/no-hardcoded-ui-copy.js";

const app = resolve(import.meta.dirname, "../app/src");

const scannedFiles = [
  "ui/organisms/call-bar.tsx",
  "ui/organisms/composer.tsx",
  "ui/organisms/transcript.tsx",
  "ui/organisms/thinking-trace.tsx",
  "ui/organisms/organisms.css",
  "ui/organisms/index.ts",
  "app/ui/chat-organism-demos.tsx",
];

it("keeps emergency copy and numbers out of the organisms and gallery demo", () => {
  for (const relative of scannedFiles) {
    const file = join(app, relative);
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/tel:|\bCall\b|\b(?:15|3114)\b/);
    // The existing route markup owns this class. Allow only its exact CSS selectors.
    const copy = relative === "ui/organisms/organisms.css"
      ? source.replace(/^\.chat-emergency-calls(?: a(?::(?:hover|focus-visible))?)?(?=\s*[,{])/gm, "")
      : source;
    expect(copy, file).not.toMatch(/emergency/i);
  }
});

it("pins the only copy exemption and the exact chat label", () => {
  expect(allowedCopy).toEqual([{ path: "app/src/app/chat/chat-page.tsx", text: "Call" }]);
  const chat = readFileSync(join(app, "app/chat/chat-page.tsx"), "utf8");
  expect(chat.split("\n").map((line) => line.trim())).toContain("Call {number}");
});
