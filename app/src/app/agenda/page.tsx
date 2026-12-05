import { readAgendaView } from "../../server/agenda/agenda-read.ts";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import AgendaClient from "./agenda-client";
import type { AgendaData } from "./agenda-data";

export const dynamic = "force-dynamic";

const emptyData = (): AgendaData => ({
  appointments: [],
  reminders: [],
  initialDay: new Date().toISOString().slice(0, 10),
  calendarSync: { source: "scripted", state: "not-connected" },
});

export default async function AgendaPage() {
  let data: AgendaData;
  try {
    data = await readAgendaView(getDemoRuntime());
  } catch {
    data = emptyData();
  }
  return <AgendaClient data={data} />;
}
