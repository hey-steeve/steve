/** Client-safe props of the Home page. Plain data only: no server import. */
import type { AgendaAppointment } from "./agenda/agenda-data.ts";

export type HomeCount = { readonly status: "ok"; readonly count: number } | { readonly status: "error" };

export type HomeNext =
  | { readonly status: "ok"; readonly appointment: AgendaAppointment | null }
  | { readonly status: "error" };

export type HomeData = {
  /** YYYY-MM-DD, Europe/Paris, of the demo clock. */
  readonly today: string;
  /** Appointments in the Monday to Sunday week (Europe/Paris) that holds the demo now. */
  readonly week: HomeCount;
  /** First appointment that starts at or after the demo now. */
  readonly next: HomeNext;
  /** Received documents (Vault metadata). */
  readonly documents: HomeCount;
  /** Pending confirmations: the same query as Inbox. */
  readonly inbox: HomeCount;
};
