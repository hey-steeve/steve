import { findScriptedMail } from "../../../../server/demo/demo-mail.ts";
import { getDemoRuntime } from "../../../../server/demo/demo-runtime.ts";
import type { DemoRuntime } from "../../../../server/demo/demo-runtime.ts";
import { createScriptedMailIntake } from "../../../../server/mail-intake/scripted-mail-intake.ts";
import type { ScriptedMailIntake } from "../../../../server/mail-intake/scripted-mail-intake.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1024;
const json = (body: unknown, status: number): Response => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const invalid = (): Response => json({ source: "scripted", status: "invalid" }, 400);

// One intake per demo runtime: its memory fallback must outlive a request, and a replaced runtime gets a fresh intake.
const intakes = new WeakMap<DemoRuntime, ScriptedMailIntake>();
function intakeFor(demo: DemoRuntime): ScriptedMailIntake {
  let intake = intakes.get(demo);
  if (intake === undefined) {
    intake = createScriptedMailIntake({ demo, dataDir: demo.dataDir });
    intakes.set(demo, intake);
  }
  return intake;
}

/** Reads at most MAX_BODY_BYTES. Undefined when too large or unreadable. */
async function readCapped(request: Request): Promise<string | undefined> {
  if (request.body === null) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Cancellation failure must not change the 400.
        }
        return undefined;
      }
      chunks.push(value);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return undefined;
  }
}

/** Strict: exactly one key `mailId`, a string. Returns the catalog message or undefined. */
function parseBody(text: string): Readonly<Record<string, unknown>> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const keys = Object.keys(parsed);
  const mailId: unknown = Reflect.get(parsed, "mailId");
  if (keys.length !== 1 || typeof mailId !== "string") return undefined;
  return findScriptedMail(mailId);
}

/** Demo only. Read on every request. Exactly "1" turns it on. */
const demoModeOn = (): boolean => process.env["STEVE_DEMO_MODE"] === "1";
const notFound = (): Response => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  if (!demoModeOn()) return notFound();
  const text = await readCapped(request);
  if (text === undefined) return invalid();
  const message = parseBody(text);
  if (message === undefined) return invalid();
  try {
    const result = await intakeFor(getDemoRuntime()).receive(message);
    if (result.status === "error") return json(result, 503);
    return json(result, result.status === "retry-needed" ? 202 : 200);
  } catch {
    return json({ source: "scripted", status: "error", reason: "unavailable" }, 503);
  }
}
