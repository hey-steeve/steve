import type { CatalogKey } from "../i18n";
import type { PatientMemory } from "./store";

type Translate = (key: CatalogKey) => string;

export function memoryFacts(memory: PatientMemory, member: boolean, t: Translate) {
  // Read back declared data in display order, without medical interpretation.
  const facts = memory.identity.children.map(({ givenName, ageYears }) => ({
    label: t("profile.family"),
    text: `${givenName}, ${t(ageYears === 1 ? "profile.age.one" : "profile.age.other").replace("{age}", String(ageYears))}`,
  }));
  const visits = memory.declaredHistory.filter((entry) => entry.kind === "visit");
  const doctor = visits.find((visit) => visit.specialty === "médecin traitant");
  if (doctor) facts.push({ label: t("profile.memory.doctor"), text: doctor.practitioner.name });
  for (const text of memory.preferences) facts.push({ label: t("profile.memory.preference"), text });
  const last = visits.at(-1);
  if (last) facts.push({ label: t("profile.memory.lastAppointment"), text: `${last.reason} · ${last.specialty}` });

  const shown = member ? facts : facts.slice(0, 2);
  const hidden = facts.length - shown.length;
  return {
    facts: shown,
    locked: hidden > 0 ? {
      label: t(hidden === 1 ? "profile.memory.locked.one" : "profile.memory.locked.other").replace("{count}", String(hidden)),
      description: t("profile.memory.locked.description"),
      tag: t("profile.plan.withAlan"),
    } : undefined,
  };
}
