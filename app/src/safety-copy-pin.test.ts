import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { chatHttpResult } from "./chat/request";
import { voiceInstructions, voiceOnlyRules } from "./voice/voice-instructions";

export const pinUpdateProcedure = [
  "Safety copy needs Spidey's explicit approval before merge (AGENTS.md).",
  "To update this pin deliberately, do it in the last front issue (#289, French cutover):",
  "change the expected constants in this same test file, in the same PR as the copy change.",
  "For files, recompute with `shasum -a 256 <path>` and `wc -c <path>`. For the two call sites, edit the literal.",
  "No earlier PR may retarget this pin.",
].join("\n");

export function pinMismatch(
  actual: Uint8Array | string,
  expected: { readonly sha256: string; readonly bytes: number } | string,
  label = "pinned text",
): string | null {
  const data = typeof actual === "string" ? Buffer.from(actual, "utf8") : Buffer.from(actual);
  const same =
    typeof expected === "string"
      ? typeof actual === "string" && actual === expected
      : data.length === expected.bytes &&
        createHash("sha256").update(data).digest("hex") === expected.sha256;
  return same ? null : `Pinned safety text changed: ${label}.\n${pinUpdateProcedure}`;
}

const pinnedFiles = [
  {
    path: "app/api/chat/emergency-templates.ts",
    sha256: "228aa2741491287494bc2aa3554eff59e7e72d65f553908e9f0c678bbfdc3699",
    bytes: 25149,
  },
  {
    path: "app/api/chat/system-prompt.ts",
    sha256: "1ce37e8c3553a842a15bc10049efee30715d00ad6d8f9f00f6cb8aa8bcbfe718",
    bytes: 144,
  },
  {
    path: "app/api/chat/prompt-base.ts",
    sha256: "c73a4f384d1cf6f223d11852f7be0e4e4daa23a3b466a5320a613b0beacd4dcd",
    bytes: 7541,
  },
] as const;

const pinnedVoiceLanguage =
  "You always speak English, even when the caller speaks another language.";
const pinnedMockReply =
  "[Simulated reply] You asked: I have a headache since this morning. I don't diagnose. In an emergency, call 15.";

function readPinned(path: string): Buffer {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)));
}

function mockedReply(question: string): unknown {
  const result = chatHttpResult({ messages: [{ role: "user", content: question }] });
  return result.status === 200 && "reply" in result.body ? result.body.reply : result.body;
}

describe("safety copy pin", () => {
  for (const file of pinnedFiles) {
    it(`pins the bytes of ${file.path}`, () => {
      expect(pinMismatch(readPinned(file.path), file, file.path), "pin").toBeNull();
    });
  }

  it("pins the voice language instruction", () => {
    expect(pinMismatch(voiceOnlyRules.english, pinnedVoiceLanguage, "voiceOnlyRules.english"), "pin").toBeNull();
    expect(voiceInstructions([]), "voice instructions").toContain(`- ${pinnedVoiceLanguage}`);
  });

  it("pins the mock chat reply", () => {
    const reply = mockedReply("I have a headache since this morning");
    expect(pinMismatch(String(reply), pinnedMockReply, "mockReply in app/src/chat/request.ts"), "pin").toBeNull();
  });

  it("reports a mismatch for a one-character edit of each pinned input", () => {
    for (const file of pinnedFiles) {
      const edited = Buffer.from(readPinned(file.path));
      edited[100] = edited[100] === 0x78 ? 0x79 : 0x78;
      const message = pinMismatch(edited, file, file.path);
      expect(message).toContain(`Pinned safety text changed: ${file.path}`);
      expect(message).toContain("explicit approval");
      expect(message).toContain("#289");
      expect(message).toContain("shasum -a 256");
      expect(message).toContain("No earlier PR");
    }
    for (const [label, text] of [
      ["voice", pinnedVoiceLanguage],
      ["mock", pinnedMockReply],
    ] as const) {
      const message = pinMismatch(`${text}x`, text, label);
      expect(message).toContain(`Pinned safety text changed: ${label}`);
      expect(message).toContain(pinUpdateProcedure);
    }
  });
});
