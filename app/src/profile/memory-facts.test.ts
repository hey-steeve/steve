import { loadDemoPatientMemory } from "@steve/profile";
import { expect, it } from "vitest";
import { createTranslator } from "../i18n";
import { memoryFacts } from "./memory-facts";

const t = createTranslator("en");
const memory = loadDemoPatientMemory();

it("shows declared facts in order and withholds everything after the first two for free accounts", () => {
  const member = memoryFacts(memory, true, t);
  expect(member.facts).toEqual([
    { label: "Family", text: "Lina, 4 years old" },
    { label: "Regular doctor", text: "Nadège Quillien" },
    { label: "Preference", text: "Créneaux après 18 h en semaine, ou le samedi matin." },
    { label: "Preference", text: "Prévenir la veille si le rendez-vous est en journée." },
    { label: "Last appointment", text: "Visite de suivi pour Lina · pédiatre" },
  ]);
  expect(member.locked).toBeUndefined();

  const free = memoryFacts(memory, false, t);
  expect(free.facts).toEqual(member.facts.slice(0, 2));
  expect(free.locked).toMatchObject({ label: "3 more memories", tag: "With Alan" });
});

it("omits the locked row when nothing is hidden and inflects a single hidden fact in French", () => {
  const t = createTranslator("fr");
  const profile = { ...memory, declaredHistory: [], preferences: ["Après 18 h"] };
  expect(memoryFacts(profile, false, t)).toEqual({
    facts: [{ label: "Famille", text: "Lina, 4 ans" }, { label: "Préférence", text: "Après 18 h" }],
    locked: undefined,
  });
  expect(memoryFacts({ ...profile, preferences: ["Après 18 h", "Le samedi"] }, false, t).locked)
    .toMatchObject({ label: "1 souvenir de plus", tag: "Avec Alan" });
});
