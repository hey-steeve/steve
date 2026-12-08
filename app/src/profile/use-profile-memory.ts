"use client";

import { useState } from "react";
import type { CatalogKey } from "../i18n";
import { createInMemoryProfileStore, type PatientMemory, type ProfileMutationError } from "./store";

const mutationMessages: Record<ProfileMutationError, CatalogKey> = {
  "invalid-input": "profile.error.invalid",
  duplicate: "profile.error.duplicate",
  "not-found": "profile.error.missing",
  "limit-reached": "profile.error.limit",
};

export function useProfileMemory(initialMemory?: PatientMemory) {
  const [store] = useState(() => createInMemoryProfileStore(initialMemory));
  const [memory, setMemory] = useState(() => store.get());
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; key: CatalogKey } | null>(null);

  function applyMutation(result: ReturnType<typeof store.addPreference>, successKey: CatalogKey) {
    if (!result.ok) {
      setFeedback({ kind: "error", key: mutationMessages[result.reason] });
      return false;
    }
    setMemory(result.memory);
    setFeedback({ kind: "ok", key: successKey });
    return true;
  }

  return {
    memory,
    feedback,
    clearFeedback: () => setFeedback(null),
    addPreference: (value: string) => applyMutation(store.addPreference(value), "profile.preferences.added"),
    removePreference: (value: string) => applyMutation(store.removePreference(value), "profile.preferences.removed"),
    addNote: (value: string) => applyMutation(store.addDeclaredNote(value), "profile.note.saved"),
  };
}
