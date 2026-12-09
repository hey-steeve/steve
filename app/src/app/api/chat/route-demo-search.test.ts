import { afterEach, beforeEach, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({ triage: vi.fn(async () => null), clockFails: false }));

vi.mock("../jev", () => ({ triageWithJev: spies.triage }));
vi.mock("../../../server/demo/demo-runtime.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../server/demo/demo-runtime.ts")>();
  return {
    ...real,
    getDemoRuntime: () => {
      if (spies.clockFails) throw new Error("clock down");
      return { now: async () => new Date("2026-12-02T08:00:00+01:00") };
    },
  };
});

import { POST } from "./route.js";

const issue = "Trouve-moi un médecin généraliste à Paris 11e, secteur 1, pour jeudi matin";
const directory = { specialty: "Médecine générale", postalCode: "75011", conventionnement: "secteur-1" };
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  spies.clockFails = false;
  spies.triage.mockClear();
  fetchMock = vi.fn<typeof fetch>(async () => {
    throw new Error("network");
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Turn = { role: "user" | "assistant"; content: string };

function postTurns(messages: Turn[]): Promise<Response> {
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    }),
  );
}

function post(content: string): Promise<Response> {
  return postTurns([{ role: "user", content }]);
}

function live(): void {
  vi.stubEnv("STEVE_CHAT_LIVE", "1");
  vi.stubEnv("OPENROUTER_API_KEY", "test-openrouter-key");
}

it.each([undefined, "0", "true", " 1 "])("demo flag %j never scripts the search", async (flag) => {
  live();
  if (flag !== undefined) vi.stubEnv("STEVE_DEMO_MODE", flag);
  fetchMock.mockImplementation(async () => Response.json({ model: "m", choices: [{ message: { content: "Ok." } }] }));
  const body: unknown = await (await post(issue)).json();
  expect(body).not.toHaveProperty("demoSearch");
  expect(fetchMock).toHaveBeenCalled();
});

it("answers the scripted search without any model or triage call", async () => {
  live();
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const response = await post(issue);
  expect(response.status).toBe(200);
  expect(response.headers.get("x-steve-triage")).toBeNull();
  const body: unknown = await response.json();
  expect(body).toEqual({
    directory,
    demoSearch: {
      slot: { startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" },
      window: { startsAt: "2026-12-03T09:00:00+01:00", endsAt: "2026-12-03T12:00:00+01:00" },
    },
  });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(spies.triage).not.toHaveBeenCalled();
});

it("returns the directory only when the message has no time", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const body: unknown = await (await post("Trouve-moi un généraliste à Paris 11e, secteur 1")).json();
  expect(body).toEqual({ directory });
});

it("falls through to the mock reply when nothing matches", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const demo = await post("Bonjour");
  vi.unstubAllEnvs();
  const plain = await post("Bonjour");
  expect(await demo.json()).toEqual(await plain.json());
});

it("falls through to the live reply when nothing matches", async () => {
  live();
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  fetchMock.mockImplementation(async () => Response.json({ model: "m", choices: [{ message: { content: "D'accord." } }] }));
  const body: unknown = await (await post("Bonjour")).json();
  expect(body).toMatchObject({ reply: "D'accord." });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("drops the slot when the clock fails", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  spies.clockFails = true;
  expect(await (await post(issue)).json()).toEqual({ directory });
});

it("carries no standalone emergency number", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const text = JSON.stringify(await (await post(issue)).json());
  expect(text).not.toMatch(/\b(?:15|3114|112)\b/u);
});

it("reads the demo flag on every request", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  expect(await (await post(issue)).json()).toHaveProperty("demoSearch");
  vi.stubEnv("STEVE_DEMO_MODE", "0");
  expect(await (await post(issue)).json()).not.toHaveProperty("demoSearch");
});

it("scripts the reply only when every user turn is a vetted search", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const reply = "Je cherche pour vous.";
  const issueFirst = await postTurns([
    { role: "user", content: issue },
    { role: "assistant", content: reply },
    { role: "user", content: "Bonjour" },
  ]);
  expect(await issueFirst.json()).not.toHaveProperty("directory");
  const issueLast = await postTurns([
    { role: "user", content: "Bonjour" },
    { role: "assistant", content: reply },
    { role: "user", content: issue },
  ]);
  expect(await issueLast.json()).not.toHaveProperty("directory");
  const both = await postTurns([
    { role: "user", content: issue },
    { role: "assistant", content: reply },
    { role: "user", content: issue },
  ]);
  expect(await both.json()).toMatchObject({ directory, demoSearch: expect.anything() });
});

it("keeps triage on a directory turn after an earlier emergency turn", async () => {
  live();
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const response = await postTurns([
    { role: "user", content: "J’ai une forte douleur dans la poitrine." },
    { role: "assistant", content: "Appelle le 15 maintenant." },
    { role: "user", content: "Trouve-moi un cardiologue près du 75011." },
  ]);
  expect(spies.triage).toHaveBeenCalled();
  expect(await response.json()).not.toHaveProperty("demoSearch");
});

it("reads the last user message when every turn is a vetted search", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const response = await postTurns([
    { role: "user", content: issue },
    { role: "assistant", content: "Je cherche pour vous." },
    { role: "user", content: "Trouve-moi un cardiologue à Paris 12e" },
  ]);
  expect(await response.json()).toEqual({
    directory: { specialty: "Cardiologie et maladies vasculaires", postalCode: "75012" },
  });
});
