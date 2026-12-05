import { join } from "node:path";
import { tmpdir } from "node:os";
import { findScriptedMail } from "../../../../server/demo/demo-mail.ts";
import { getDemoRuntime } from "../../../../server/demo/demo-runtime.ts";
import { createScriptedMailIntake } from "../../../../server/mail-intake/scripted-mail-intake.ts";
import type { ScriptedMailIntake } from "../../../../server/mail-intake/scripted-mail-intake.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 1024;
const json = (body: unknown, status: number): Response => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const invalid = (): Response => json({ source: "scripted", status: "invalid" }, 400);

// One intake per process and data dir. Its memory fallback must outlive a request.
let cached: { readonly dir: string; readonly intake: ScriptedMailIntake } | undefined;
function intake(): ScriptedMailIntake {
  const dir = process.env["STEVE_DEMO_DATA_DIR"] ?? join(tmpdir(), "steve-demo");
  if (cached?.dir !== dir) cached = { dir, intake: createScriptedMailIntake({ demo: { mutate: (task) => getDemoRuntime().mutate(task) }, dataDir: dir }) };
  return cached.intake;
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

export async function POST(request: Request): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return invalid();
  const message = parseBody(text);
  if (message === undefined) return invalid();
  try {
    const result = await intake().receive(message);
    if (result.status === "error") return json(result, 503);
    return json(result, result.status === "retry-needed" ? 202 : 200);
  } catch {
    return json({ source: "scripted", status: "error", reason: "unavailable" }, 503);
  }
}
