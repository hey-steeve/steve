import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJourneyRuntime } from "../../journey/runtime.ts";
import type { JourneyRuntime } from "../../journey/runtime.ts";
import { buildDemoMail, findScriptedMail } from "../demo/demo-mail.ts";
import { createScriptedMailIntake, upsert } from "./scripted-mail-intake.ts";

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
  const runtime = wrap(createJourneyRuntime({ dataDir: dir, now, ...buildDemoMail(now, dir) }));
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

  it("several outbox rows with the same id as the fresh mail give one pending handoff", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify([{ id: mailId, event: {} }, { id: mailId, event: {} }, { id: mailId, event: {} }]));
    const { runtime, intake } = make();
    const result = await intake.receive(message);
    expect(result.handoffs).toEqual([{ id: mailId, status: "pending" }]);
    expect((await runtime.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    expect(outbox()).toEqual([]);
  });

  it("several outbox rows with an id that is not in the fresh mail give one handoff", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify([{ id: "stale", event: {} }, { id: "stale", event: {} }]));
    const { intake } = make();
    const result = await intake.receive(message);
    expect(result.handoffs.filter((h) => h.id === "stale")).toHaveLength(1);
    expect(result.handoffs.map((h) => h.id).sort()).toEqual([mailId, "stale"].sort());
  });

  it("upsert keeps one row per id, at the first position of that id", () => {
    const row = (id: string, event: unknown = {}) => ({ id, event });
    expect(upsert([row("a", 1), row("b"), row("a", 2), row("c"), row("a", 3)], row("a", 9))).toEqual([row("a", 9), row("b"), row("c")]);
    expect(upsert([row("a")], row("b"))).toEqual([row("a"), row("b")]);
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

  describe("write-ahead intents", () => {
    const intentFile = () => join(dir, "inbound-confirmation-intents.json");
    const intents = (): unknown[] => (existsSync(intentFile()) ? JSON.parse(readFileSync(intentFile(), "utf8")) : []);
    const other = findScriptedMail("demo-mail-confirmation-2");

    it("a lost confirmation is delivered by the next receive of any catalog mail, then the files are empty", async () => {
      // A dead process left its intent: the inbox never committed it, the outbox never got its event.
      writeFileSync(intentFile(), JSON.stringify([{ id: mailId, message }]));
      const { runtime, intake } = make();
      const result = await intake.receive(other);
      expect(result.handoffs.map((h) => [h.id, h.status]).sort()).toEqual([[mailId, "pending"], ["demo-mail-confirmation-2", "pending"]]);
      expect((await runtime.pendingConfirmations()).items.map((p) => p.id).sort()).toEqual([mailId, "demo-mail-confirmation-2"]);
      expect(intents()).toEqual([]);
      expect(outbox()).toEqual([]);
    });

    it("recovery twice is idempotent: no second pending record, the second pass is a duplicate", async () => {
      writeFileSync(intentFile(), JSON.stringify([{ id: mailId, message }]));
      const { runtime, intake } = make();
      await intake.receive(other);
      writeFileSync(intentFile(), JSON.stringify([{ id: mailId, message }]));
      const again = await intake.receive(other);
      expect(again.inbound).toBe("duplicate");
      expect((await runtime.pendingConfirmations()).items.filter((p) => p.id === mailId)).toHaveLength(1);
      expect(intents()).toEqual([]);
    });

    it("a normal receive leaves no intent and one pending record", async () => {
      const { intake } = make();
      await intake.receive(message);
      expect(intents()).toEqual([]);
      expect(pending().map((p) => p.id)).toEqual([mailId]);
    });

    it("the intent is on disk before the inbox commits", async () => {
      let seen: unknown[] = [];
      const { intake } = make((runtime) => ({
        ...runtime,
        receiveInboundMessage: (input) => {
          seen = intents();
          return runtime.receiveInboundMessage(input);
        },
      }));
      await intake.receive(message);
      expect(seen).toEqual([{ id: mailId, message }]);
    });

    it("a crash after the inbox commit and before the outbox write keeps the intent", async () => {
      const path = join(dir, "inbound-confirmation-outbox.json");
      const { intake } = make((runtime) => ({
        ...runtime,
        receiveInboundMessage: async (input) => {
          const result = await runtime.receiveInboundMessage(input);
          mkdirSync(path);
          return result;
        },
      }));
      await intake.receive(message);
      expect(intents()).toEqual([{ id: mailId, message }]);
    });

    it("a corrupt intent file gives outbox-unreadable and the inbox is never called", async () => {
      writeFileSync(intentFile(), "{bad");
      const { runtime, intake } = make();
      const refused = await intake.receive(message);
      expect(refused).toMatchObject({ status: "error", reason: "outbox-unreadable", inbound: "not-run" });
      expect(readFileSync(intentFile(), "utf8")).toBe("{bad");
      expect(pending()).toEqual([]);
      writeFileSync(intentFile(), "[]");
      const accepted = await intake.receive(message);
      expect(accepted).toMatchObject({ status: "processed", inbound: "processed" });
      expect((await runtime.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    });

    it("a replayed intent stays while its event is not in the outbox file", async () => {
      writeFileSync(intentFile(), JSON.stringify([{ id: mailId, message }]));
      const path = join(dir, "inbound-confirmation-outbox.json");
      let blocked = false;
      const { intake } = make((runtime) => ({
        ...runtime,
        receiveInboundMessage: async (input) => {
          const result = await runtime.receiveInboundMessage(input);
          if (!blocked) mkdirSync(path);
          blocked = true;
          return result;
        },
      }));
      await intake.receive(other);
      expect(intents()).toContainEqual({ id: mailId, message });
    });

    it.each([[[{ id: 1, message: {} }]], [[{ id: "", message: {} }]], [[{ id: "a" }]], [[{ id: "a", message: [] }]], [{}]])("an intent file with a bad shape %j gives outbox-unreadable", async (bad) => {
      writeFileSync(intentFile(), JSON.stringify(bad));
      const { intake } = make();
      expect(await intake.receive(message)).toMatchObject({ status: "error", reason: "outbox-unreadable", inbound: "not-run" });
    });

    it("an unwritable intent file refuses before the inbox commits", async () => {
      mkdirSync(intentFile());
      const { intake } = make();
      const refused = await intake.receive(message);
      expect(refused).toMatchObject({ status: "error", reason: "outbox-unreadable", inbound: "not-run" });
    });

    const counting = () => {
      const calls = { inbound: 0 };
      const wrap: Wrap = (runtime) => ({
        ...runtime,
        receiveInboundMessage: (input) => {
          calls.inbound += 1;
          return runtime.receiveInboundMessage(input);
        },
      });
      return { calls, wrap };
    };

    it.each([
      ["oversize", { providerMessageId: "big", pad: "x".repeat(256 * 1024) }, "outbox-full"],
      ["unserializable", { providerMessageId: "big", pad: 1n }, "invalid-message"],
    ])("a %s message writes nothing, never reaches the inbox, and does not brick the intake", async (_name, bad, reason) => {
      const { calls, wrap } = counting();
      const { intake } = make(wrap);
      expect(await intake.receive(bad)).toMatchObject({ status: "error", reason, inbound: "not-run" });
      expect(calls.inbound).toBe(0);
      expect(existsSync(intentFile())).toBe(false);
      expect(await intake.receive(message)).toMatchObject({ status: "processed", inbound: "processed" });
      expect(pending().map((p) => p.id)).toEqual([mailId]);
    });

    it("an invalid message without an id does not create the intent file", async () => {
      const { intake } = make();
      expect(await intake.receive({ nope: 1 })).toMatchObject({ status: "error", inbound: "error" });
      expect(existsSync(intentFile())).toBe(false);
    });

    it("an unrecoverable intent is dropped", async () => {
      writeFileSync(intentFile(), JSON.stringify([{ id: "junk", message: { providerMessageId: "junk" } }]));
      const { intake } = make();
      await intake.receive(message);
      expect(intents()).toEqual([]);
    });
  });

  it.each([undefined, 1, "relative/dir", "/a\0b"])("rejects data dir %j", (bad) => {
    const demo = { mutate: () => Promise.reject(new Error("unused")) };
    expect(() => Reflect.apply(createScriptedMailIntake, undefined, [{ demo, dataDir: bad }])).toThrow(TypeError);
  });
});
