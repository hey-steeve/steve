// @vitest-environment happy-dom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createInMemoryProfileStore } from "./store";
import { useProfileMemory } from "./use-profile-memory";

afterEach(cleanup);

it("keeps the previous memory on a failed removal and clears feedback without undoing a successful removal", () => {
  const preference = "After work";
  const initialMemory = { ...createInMemoryProfileStore().get(), preferences: [preference] };
  const { result } = renderHook(() => useProfileMemory(initialMemory));

  act(() => { expect(result.current.removePreference("Before work")).toBe(false); });
  expect(result.current.feedback).toEqual({ kind: "error", key: "profile.error.missing" });
  expect(result.current.memory.preferences).toEqual([preference]);

  act(() => { expect(result.current.removePreference(preference)).toBe(true); });
  expect(result.current.feedback).toEqual({ kind: "ok", key: "profile.preferences.removed" });
  expect(result.current.memory.preferences).toEqual([]);

  act(() => result.current.clearFeedback());
  expect(result.current.feedback).toBeNull();
  expect(result.current.memory.preferences).toEqual([]);
});
