import { revalidatePath } from "next/cache";
import { afterEach, expect, it, vi } from "vitest";
import { accept, propose } from "../../server/chat/lab-proposal";
import { getDemoRuntime } from "../../server/demo/demo-runtime";
import { acceptLabAppointment, proposeLabAppointment } from "./lab-proposal";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../server/chat/lab-proposal", () => ({ accept: vi.fn(), propose: vi.fn() }));
vi.mock("../../server/demo/demo-runtime", () => ({ getDemoRuntime: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it("returns unavailable with demo off before touching the runtime", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "0");
  expect(await proposeLabAppointment()).toEqual({ kind: "unavailable" });
  expect(await acceptLabAppointment("proposal-vitd-2025-09")).toEqual({ kind: "unavailable" });
  expect(getDemoRuntime).not.toHaveBeenCalled();
  expect(propose).not.toHaveBeenCalled();
  expect(accept).not.toHaveBeenCalled();
  expect(revalidatePath).not.toHaveBeenCalled();
});

it("forwards the proposed id and refreshes the destination pages on confirmation", async () => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const demo = {
    read: vi.fn(), mutate: vi.fn(), now: vi.fn(), setTime: vi.fn(),
    advanceTime: vi.fn(), close: vi.fn(), ready: Promise.resolve(), dataDir: "/synthetic",
  };
  vi.mocked(getDemoRuntime).mockReturnValue(demo);
  const proposal = {
    kind: "proposal", proposalId: "proposal-vitd-2025-09",
    text: "A result is outside its reference range. Book a check-up?", source: "scripted",
  } as const;
  const booked = {
    kind: "confirmed", appointmentId: "booking-proposal-vitd-2025-09", practitionerName: "Camille Lunéval",
    startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00", source: "scripted",
  } as const;
  vi.mocked(propose).mockResolvedValue(proposal);
  vi.mocked(accept).mockResolvedValue(booked);
  expect(await proposeLabAppointment()).toEqual(proposal);
  expect(propose).toHaveBeenCalledExactlyOnceWith(demo);
  expect(await acceptLabAppointment(proposal.proposalId)).toEqual(booked);
  expect(accept).toHaveBeenCalledExactlyOnceWith(demo, proposal.proposalId);
  expect(vi.mocked(revalidatePath).mock.calls).toEqual([["/agenda"], ["/reminders"], ["/"]]);
});
