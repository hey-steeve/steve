import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJourneyRuntime } from "../../journey/runtime.ts";
import type { JourneyRuntime } from "../../journey/runtime.ts";
import { buildDemoMail, findScriptedMail } from "../demo/demo-mail.ts";
import { createScriptedMailIntake } from "./scripted-mail-intake.ts";

const mailId = "demo-mail-confirmation-1";
const message = findScriptedMail(mailId);
const now = () => new Date("2026-12-01T08:00:00Z");
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scripted-intake-"));
});
afterEach(() => {
  chmodSync(dir, 0o700);
  rmSync(dir, { recursive: true, force: true });
});

type Wrap = (runtime: JourneyRuntime) => JourneyRuntime;
function make(wrap: Wrap = (r) => r) {
  const runtime = wrap(createJourneyRuntime({ dataDir: dir, now, ...buildDemoMail(now) }));
  const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
  return { runtime, intake };
}
const pending = (): { id: string }[] => (existsSync(join(dir, "pending-confirmations.json")) ? JSON.parse(readFileSync(join(dir, "pending-confirmations.json"), "utf8")) : []);
const outbox = (): unknown[] => JSON.parse(readFileSync(join(dir, "inbound-confirmation-outbox.json"), "utf8"));
const logCount = async (runtime: JourneyRuntime) => (await runtime.actionLog.read()).filter((e) => e.action === "email-confirmation-received").length;
const failOnce: Wrap = (runtime) => {
  let calls = 0;
  return {
    ...runtime,
    receiveEmailConfirmation: (event) =>
      ++calls === 1 ? Promise.resolve({ status: "error", reason: "store-failed" } as const) : runtime.receiveEmailConfirmation(event),
  };
};

describe("scripted mail intake", () => {
  it("creates one pending confirmation with source scripted", async () => {
    const { intake } = make();
    const result = await intake.receive(message);
    expect(result).toMatchObject({ source: "scripted", status: "processed", inbound: "processed", providerMessageId: mailId });
    expect(pending().map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("a corrupt outbox row with the same id is replaced by the fresh event", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify([{ id: mailId, event: {} }]));
    const { runtime, intake } = make();
    const result = await intake.receive(message);
    expect(result.handoffs).toEqual([{ id: mailId, status: "pending" }]);
    expect((await runtime.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("a corrupt pending file keeps the held row and asks for a retry", async () => {
    writeFileSync(join(dir, "pending-confirmations.json"), "not json");
    const { intake } = make();
    const result = await intake.receive(message);
    expect(result.status).toBe("retry-needed");
    expect(result.handoffs).toEqual([{ id: mailId, status: "retry-needed", reason: "store-failed" }]);
    expect(outbox()).toHaveLength(1);
    expect(readFileSync(join(dir, "pending-confirmations.json"), "utf8")).toBe("not json");
  });

  it("failure then retry of the same mail gives exactly one pending confirmation", async () => {
    const { intake } = make(failOnce);
    const first = await intake.receive(message);
    expect(first.status).toBe("retry-needed");
    expect(outbox()).toHaveLength(1);
    expect(pending()).toEqual([]);
    const second = await intake.receive(message);
    expect(second).toMatchObject({ source: "scripted", status: "duplicate-finished", inbound: "duplicate" });
    expect(pending().map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("a new instance and runtime on the same dir drains a held event", async () => {
    const first = make(failOnce);
    await first.intake.receive(message);
    expect(outbox()).toHaveLength(1);
    const second = make();
    const result = await second.intake.receive(message);
    expect(result.status).not.toBe("retry-needed");
    expect(pending().map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("the same mail twice keeps one pending confirmation and one log entry", async () => {
    const { intake, runtime } = make();
    await intake.receive(message);
    const again = await intake.receive(message);
    expect(again.status).toBe("duplicate-finished");
    expect(pending()).toHaveLength(1);
    expect(await logCount(runtime)).toBe(1);
  });

  it("a corrupt outbox gives an error, stays untouched and creates nothing", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), "{bad");
    const { intake } = make();
    const result = await intake.receive(message);
    expect(result).toMatchObject({ source: "scripted", status: "error", reason: "outbox-unreadable" });
    expect(readFileSync(join(dir, "inbound-confirmation-outbox.json"), "utf8")).toBe("{bad");
    expect(pending()).toEqual([]);
  });

  it("an outbox write failure falls back to memory and a retry finishes", async () => {
    const path = join(dir, "inbound-confirmation-outbox.json");
    let blocked = false;
    const { intake } = make((runtime) => {
      const wrapped = failOnce(runtime);
      return {
        ...wrapped,
        // After the inbound step, a directory takes the outbox path: the rename fails.
        receiveInboundMessage: async (input) => {
          const result = await wrapped.receiveInboundMessage(input);
          if (!blocked) mkdirSync(path);
          blocked = true;
          return result;
        },
      };
    });
    const first = await intake.receive(message);
    expect(first.status).toBe("retry-needed");
    expect(pending()).toEqual([]);
    rmSync(path, { recursive: true });
    const second = await intake.receive(message);
    expect(second.status).toBe("duplicate-finished");
    expect(pending().map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("memory beats a stale disk row with the same id after a failed outbox write", async () => {
    const path = join(dir, "inbound-confirmation-outbox.json");
    const stale = JSON.stringify([{ id: mailId, event: {} }]);
    writeFileSync(path, stale);
    let blocked = false;
    const { runtime, intake } = make((r) => {
      const wrapped = failOnce(r);
      return {
        ...wrapped,
        receiveInboundMessage: async (input) => {
          const result = await wrapped.receiveInboundMessage(input);
          if (!blocked) {
            blocked = true;
            rmSync(path);
            mkdirSync(path);
          }
          return result;
        },
      };
    });
    expect((await intake.receive(message)).status).toBe("retry-needed");
    rmSync(path, { recursive: true });
    writeFileSync(path, stale);
    expect((await intake.receive(message)).status).toBe("duplicate-finished");
    expect((await runtime.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("a full outbox refuses before the inbox ingests, and one pending confirmation lands after it drains", async () => {
    const held = Array.from({ length: 64 }, (_, i) => ({ id: `old-${i}`, event: { provenance: { providerMessageId: `old-${i}` } } }));
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify(held));
    let inboundCalls = 0;
    const { intake } = make((runtime) => ({
      ...runtime,
      receiveInboundMessage: (input) => {
        inboundCalls += 1;
        return runtime.receiveInboundMessage(input);
      },
    }));
    const refused = await intake.receive(message);
    expect(refused).toMatchObject({ status: "error", reason: "outbox-full", inbound: "not-run" });
    expect(inboundCalls).toBe(0);
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), "[]");
    const accepted = await intake.receive(message);
    expect(accepted.status).toBe("processed");
    expect(inboundCalls).toBe(1);
    expect(pending().map((p) => p.id)).toEqual([mailId]);
  });

  it.each([undefined, 1, "relative/dir", "/a\0b"])("rejects data dir %j", (bad) => {
    const demo = { mutate: () => Promise.reject(new Error("unused")) };
    expect(() => Reflect.apply(createScriptedMailIntake, undefined, [{ demo, dataDir: bad }])).toThrow(TypeError);
  });
});
