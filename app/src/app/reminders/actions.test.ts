import { beforeEach, expect, it, vi } from "vitest";

const demo = vi.hoisted(() => {
  const log: string[] = [];
  return { clock: 0, log, due: 0, mutate: vi.fn() };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../server/demo/demo-runtime", () => ({
  getDemoRuntime: () => ({
    now: async () => new Date(demo.clock),
    read: async () => ({ ok: true, value: [{ dueAt: new Date(demo.due).toISOString(), state: { status: "pending" } }] }),
    advanceTime: async (ms: number) => {
      await Promise.resolve();
      demo.log.push(`advance:${ms}`);
      demo.clock += ms;
    },
    setTime: async () => {
      throw new Error("setTime must not be used");
    },
    mutate: async (...args: unknown[]) => {
      demo.mutate(...args);
      demo.log.push("dispatch");
      return { ok: true, value: { outcomes: [{ outcome: "sent" }] } };
    },
  }),
}));

import { advanceDemoClock, answerFollowUp } from "./actions";

beforeEach(() => {
  Object.assign(demo, { clock: 1000, log: [], due: 5000 });
  demo.mutate.mockReset();
});

it("serializes concurrent advances and never moves the clock backwards", async () => {
  const [a, b] = await Promise.all([advanceDemoClock(), advanceDemoClock()]);
  expect(a).toEqual({ status: "dispatched", sent: 1 });
  expect(b).toEqual({ status: "dispatched", sent: 1 });
  expect(demo.log).toEqual(["advance:4000", "dispatch", "dispatch"]);
  expect(demo.clock).toBe(5000);
});

it("dispatches without moving the clock when the item is already due", async () => {
  demo.due = 500;
  expect(await advanceDemoClock()).toEqual({ status: "dispatched", sent: 1 });
  expect(demo.log).toEqual(["dispatch"]);
  expect(demo.clock).toBe(1000);
});

it.each([
  ["a number id", 42, "done"],
  ["a 500-char id", "x".repeat(500), "done"],
  ["a bad value", "n-1", "maybe"],
])("rejects %s without touching the runtime", async (_name, id, value) => {
  expect(await answerFollowUp(id, value)).toEqual({ status: "invalid" });
  expect(demo.mutate).not.toHaveBeenCalled();
  expect(demo.log).toEqual([]);
});
