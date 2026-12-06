import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJourneyRuntime } from "../../journey/runtime.ts";
import { buildDemoMail, findScriptedMail } from "../demo/demo-mail.ts";

const control = vi.hoisted(() => ({ failOutbox: false }));
vi.mock("../persistence/atomic-json.ts", async (importActual) => {
  const actual = await importActual<typeof import("../persistence/atomic-json.ts")>();
  return {
    ...actual,
    writeJsonAtomic: (path: string, data: unknown) => {
      if (control.failOutbox && path.endsWith("inbound-confirmation-outbox.json")) throw new Error("disk full");
      actual.writeJsonAtomic(path, data);
    },
  };
});
const { createScriptedMailIntake } = await import("./scripted-mail-intake.ts");

const now = () => new Date("2026-12-01T08:00:00Z");
const m1 = findScriptedMail("demo-mail-confirmation-1");
const m2 = findScriptedMail("demo-mail-confirmation-2");
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scripted-memory-intent-"));
  control.failOutbox = false;
});
afterEach(() => {
  chmodSync(dir, 0o700);
  rmSync(dir, { recursive: true, force: true });
});

describe("intent whose event lives only in memory", () => {
  it("stays on disk while the outbox write fails, and its confirmation lands exactly once", async () => {
    const runtime = createJourneyRuntime({ dataDir: dir, now, ...buildDemoMail(now, dir) });
    let handoffs = 0;
    const wrapped = {
      ...runtime,
      receiveEmailConfirmation: (event: Parameters<typeof runtime.receiveEmailConfirmation>[0]) =>
        ++handoffs === 1 ? Promise.resolve({ status: "error", reason: "store-failed" } as const) : runtime.receiveEmailConfirmation(event),
    };
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(wrapped)) }, dataDir: dir });
    const intentFile = join(dir, "inbound-confirmation-intents.json");
    const intentIds = (): string[] => {
      const rows: { id: string }[] = existsSync(intentFile) ? JSON.parse(readFileSync(intentFile, "utf8")) : [];
      return rows.map((i) => i.id);
    };

    control.failOutbox = true;
    expect((await intake.receive(m1)).status).toBe("retry-needed");
    expect(intentIds()).toEqual(["demo-mail-confirmation-1"]);
    await intake.receive(m2);
    expect(intentIds()).toContain("demo-mail-confirmation-1");

    control.failOutbox = false;
    await intake.receive(m2);
    expect(intentIds()).toEqual([]);
    const ids = (await runtime.pendingConfirmations()).items.map((p) => p.id).sort();
    expect(ids).toEqual(["demo-mail-confirmation-1", "demo-mail-confirmation-2"]);
  });
});
