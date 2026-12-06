import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePath = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("../../server/demo/demo-runtime.ts", () => ({ getDemoRuntime: () => ({ mutate }) }));

import { ignoreConfirmation, validateConfirmation } from "./actions";

const runtime = {
  validateEmailConfirmation: vi.fn(),
  ignoreEmailConfirmation: vi.fn(),
};
beforeEach(() => {
  revalidatePath.mockReset();
  runtime.validateEmailConfirmation.mockReset();
  runtime.ignoreEmailConfirmation.mockReset();
  mutate.mockReset().mockImplementation((task: (r: typeof runtime) => unknown) => task(runtime));
});

describe("inbox actions", () => {
  it("refuse an invalid id without touching the runtime", async () => {
    expect(await validateConfirmation(42)).toEqual({ status: "error" });
    expect(await ignoreConfirmation("x".repeat(257))).toEqual({ status: "error" });
    expect(mutate).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("validate maps the result and revalidates inbox, agenda and home", async () => {
    runtime.validateEmailConfirmation.mockResolvedValue({ status: "already-validated", appointmentId: "demo-apt-1" });
    expect(await validateConfirmation("m1")).toEqual({ status: "validated", appointmentId: "demo-apt-1" });
    expect(runtime.validateEmailConfirmation).toHaveBeenCalledWith("m1");
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/inbox", "/agenda", "/"]);
  });

  it("ignore maps the result and revalidates", async () => {
    runtime.ignoreEmailConfirmation.mockResolvedValue({ status: "ignored" });
    expect(await ignoreConfirmation("m1")).toEqual({ status: "ignored" });
    expect(revalidatePath).toHaveBeenCalledTimes(3);
  });

  it("a thrown error becomes a bare error without raw text", async () => {
    runtime.validateEmailConfirmation.mockRejectedValue(new Error("secret path /tmp/x"));
    expect(await validateConfirmation("m1")).toEqual({ status: "error" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not revalidate when the runtime returns an error outcome", async () => {
    runtime.validateEmailConfirmation.mockResolvedValue({ status: "error" });
    runtime.ignoreEmailConfirmation.mockResolvedValue({ status: "error" });
    await validateConfirmation("m1");
    await ignoreConfirmation("m1");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("does not revalidate when mutate rejects", async () => {
    mutate.mockRejectedValue(new Error("down"));
    expect(await ignoreConfirmation("m1")).toEqual({ status: "error" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
