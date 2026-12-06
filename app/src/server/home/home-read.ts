/** Server only. Reads the Home page data from the demo runtime. Each section fails on its own. */
import type { HomeCount, HomeData, HomeNext } from "../../app/home-data.ts";
import { parisDay, readAgendaView } from "../agenda/agenda-read.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { readReceivedDocuments } from "../documents/documents-read.ts";

const DAY_MS = 86_400_000;

/** Monday and Sunday (YYYY-MM-DD) of the week that holds the Paris day. Calendar math in UTC: no DST drift. */
export function parisWeek(today: string): { readonly monday: string; readonly sunday: string } {
  const base = Date.parse(`${today}T00:00:00Z`);
  const sinceMonday = (new Date(base).getUTCDay() + 6) % 7;
  const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  return { monday: iso(base - sinceMonday * DAY_MS), sunday: iso(base + (6 - sinceMonday) * DAY_MS) };
}

const error = { status: "error" } as const;

async function readAgenda(demo: DemoRuntime, now: Date, today: string): Promise<{ week: HomeCount; next: HomeNext }> {
  try {
    const { appointments } = await readAgendaView(demo);
    const { monday, sunday } = parisWeek(today);
    const count = appointments.filter((item) => {
      const day = parisDay(new Date(item.startsAt));
      return day >= monday && day <= sunday;
    }).length;
    const next = appointments.find((item) => Date.parse(item.startsAt) >= now.getTime());
    return { week: { status: "ok", count }, next: { status: "ok", appointment: next ?? null } };
  } catch {
    return { week: error, next: error };
  }
}

async function readDocuments(demo: DemoRuntime): Promise<HomeCount> {
  const result = await readReceivedDocuments(demo);
  return result.status === "ok" ? { status: "ok", count: result.items.length } : error;
}

async function readInbox(demo: DemoRuntime): Promise<HomeCount> {
  try {
    const { count } = await demo.read((runtime) => runtime.pendingConfirmations());
    return { status: "ok", count };
  } catch {
    return error;
  }
}

/** Throws only when the demo clock fails. Calls run one after the other: the demo queue is FIFO. */
export async function readHomeView(demo: DemoRuntime): Promise<HomeData> {
  const now = await demo.now();
  const today = parisDay(now);
  const { week, next } = await readAgenda(demo, now, today);
  const documents = await readDocuments(demo);
  const inbox = await readInbox(demo);
  return { today, week, next, documents, inbox };
}
