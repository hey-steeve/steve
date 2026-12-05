import { exportAppointmentIcs } from "../../../../../server/agenda/agenda-read.ts";
import { getDemoRuntime } from "../../../../../server/demo/demo-runtime.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ID_LENGTH = 64;
const idPattern = /^[A-Za-z0-9._-]+$/;
const noStore = { "cache-control": "no-store" } as const;
const plain = (status: number): Response => new Response(null, { status, headers: noStore });

export async function GET(_request: Request, context: { readonly params: Promise<{ readonly id: string }> }): Promise<Response> {
  const { id } = await context.params;
  if (id.length > MAX_ID_LENGTH || !idPattern.test(id) || id === "." || id === "..") return plain(400);
  try {
    const result = await exportAppointmentIcs(getDemoRuntime(), id);
    if (result.status === "not-found") return plain(404);
    if (result.status === "error") return plain(503);
    return new Response(result.ics, {
      status: 200,
      headers: { ...noStore, "content-type": "text/calendar;charset=utf-8", "content-disposition": `attachment; filename="${id}.ics"` },
    });
  } catch {
    return plain(503);
  }
}
