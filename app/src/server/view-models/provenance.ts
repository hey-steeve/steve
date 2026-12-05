/** Server only. Typed provenance: the single rule that decides if an item needs the Demo tag. */

export const provenances = ["live", "scripted"] as const;
export type Provenance = (typeof provenances)[number];

/** A view-model item that declares where its data comes from. */
export type Sourced<T extends object> = T & { readonly source: Provenance };

/** A payload must not declare `source`: the constructors own it. */
type NoSource = { readonly source?: never };

const make = <T extends object>(source: Provenance, data: T & NoSource): Sourced<T> => {
  if (Object.hasOwn(data, "source")) {
    throw new Error("Provenance: data already has a source property");
  }
  return Object.freeze({ ...data, source });
};

export function live<T extends object>(data: T & NoSource): Sourced<T> {
  return make("live", data);
}

export function scripted<T extends object>(data: T & NoSource): Sourced<T> {
  return make("scripted", data);
}

/** Fail closed: anything that is not exactly "live" counts as scripted. */
export function demoTagRequired(item: { readonly source: unknown } | unknown): boolean {
  const source = typeof item === "object" && item !== null && "source" in item ? item.source : item;
  return source !== "live";
}

export function isScripted(item: { readonly source: unknown }): boolean {
  return demoTagRequired(item);
}

export type ProvenanceSummary = { live: number; scripted: number; mixed: boolean };

export function provenanceOf(items: readonly { readonly source: unknown }[]): ProvenanceSummary {
  const scriptedCount = items.filter(demoTagRequired).length;
  const liveCount = items.length - scriptedCount;
  return { live: liveCount, scripted: scriptedCount, mixed: liveCount > 0 && scriptedCount > 0 };
}
