import { DEMO_EXPORT_DAYS, DEMO_SOURCE_NAME, evolution, generateDemoExport } from "@steve/health";
import { afterEach, expect, it, vi } from "vitest";
import { createDemoClock } from "../demo/demo-clock.ts";
import { readHealthView } from "./health-read.ts";

vi.mock("server-only", () => ({}));
vi.mock("@steve/health", { spy: true });
afterEach(() => {
  vi.mocked(evolution).mockReset();
  vi.mocked(generateDemoExport).mockReset();
});

const start = "2026-12-02T00:00:00.000Z";

function demoAtStart() {
  const clock = createDemoClock({ start: new Date(start) });
  return { clock, now: async () => clock.now() };
}

it("reads the three scripted series in their daily units and includes the current UTC day", async () => {
  const view = await readHealthView(demoAtStart());
  expect(view.status).toBe("ok");
  if (view.status !== "ok") throw new Error("Expected demo health trends");
  expect(view.export).toEqual({ source: "scripted", publisher: DEMO_SOURCE_NAME });
  expect(view.items.map(({ id, source, points }) => [id, source, points[0].unit, points.length])).toEqual([
    ["weight", "scripted", "kg", 21],
    ["steps", "scripted", "count", DEMO_EXPORT_DAYS],
    ["energy", "scripted", "kcal", DEMO_EXPORT_DAYS],
  ]);
  expect(view.items.map(({ points }) => points[0].start.toISOString())).toEqual([
    "2026-10-22T00:00:00.000Z", "2026-10-22T00:00:00.000Z", "2026-10-22T00:00:00.000Z",
  ]);
  expect(view.items.map(({ points }) => points.at(-1)?.start.toISOString())).toEqual(["2026-12-01T00:00:00.000Z", start, start]);
});

it("returns the same data at a fixed demo time and shifts the window when the clock advances", async () => {
  const demo = demoAtStart();
  const initial = await readHealthView(demo);
  expect(await readHealthView(demo)).toEqual(initial);
  demo.clock.advance(86_400_000);
  const advanced = await readHealthView(demo);
  if (advanced.status !== "ok") throw new Error("Expected demo health trends");
  expect(advanced.items.map(({ points }) => points[0].start.toISOString())).toEqual([
    "2026-10-23T00:00:00.000Z", "2026-10-23T00:00:00.000Z", "2026-10-23T00:00:00.000Z",
  ]);
});

it("keeps finite points in order and drops series without a finite point", async () => {
  const first = { start: new Date("2026-11-29T00:00:00Z"), value: 73, unit: "kg" };
  const latest = { start: new Date("2026-12-01T00:00:00Z"), value: 74, unit: "kg" };
  vi.mocked(evolution)
    .mockReturnValueOnce([
      { ...first, start: new Date("2026-11-28T00:00:00Z"), value: NaN },
      first,
      latest,
      { ...latest, start: new Date(start), value: -Infinity },
    ])
    .mockReturnValueOnce([{ start: new Date(start), value: Infinity, unit: "count" }])
    .mockReturnValueOnce([]);

  const view = await readHealthView(demoAtStart());
  expect(view).toEqual({
    status: "ok",
    items: [{ id: "weight", source: "scripted", points: [first, latest] }],
    export: { source: "scripted", publisher: DEMO_SOURCE_NAME },
  });
});

it("returns an empty view when every series has only non-finite points", async () => {
  vi.mocked(evolution).mockReturnValue([{ start: new Date(start), value: Infinity, unit: "count" }]);
  await expect(readHealthView(demoAtStart())).resolves.toEqual({ status: "empty" });
});

it.each([
  ["<HealthData>", "error"],
  ["<HealthData></HealthData>", "empty"],
] as const)("reports %s as %s", async (xml, status) => {
  vi.mocked(generateDemoExport).mockReturnValueOnce(xml);
  await expect(readHealthView(demoAtStart())).resolves.toEqual({ status });
});

it("returns an error when the runtime clock cannot be read", async () => {
  const now = async () => { throw new Error("Synthetic clock failure"); };
  await expect(readHealthView({ now })).resolves.toEqual({ status: "error" });
});
