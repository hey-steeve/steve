import { resolveSpecialty } from "@steve/directory";
import type { Conventionnement } from "@steve/shared";
import type { DirectoryFilters } from "./directory-query";

export type DemoDay = { readonly kind: "tomorrow" } | { readonly kind: "weekday"; readonly weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6 };
export type DemoPart = "morning" | "afternoon";
export type DemoWhen = { readonly day: DemoDay; readonly part: DemoPart };
export type DemoSearchIntent = { readonly filters: DirectoryFilters; readonly when?: DemoWhen };

const opening = /^(?:bonjour )?(?:(?:peux tu|tu peux|pourrais tu)(?: me)? (?:trouver|chercher)|je cherche|je voudrais(?: trouver)?|(?:trouve|cherche)(?: moi)?) (?:un|une|des) (.+)$/u;
const tail = / (?:s il te plait|stp|svp)$/u;
const place = /(?:^| )(?:(?:pres du|pres de|pres d un|a|dans le|dans|autour du|autour de|vers) )?(?:paris ([1-9]|1\d|20) ?(?:eme|ieme|er|e)|(\d{5}))(?= |$)/u;
const sector = /(?:^| )(?:(?:juste|seulement|uniquement) )?(?:en )?(secteur 1|secteur 2(?: optam)?|non conventionne)(?= |$)/u;
const time = /(?:^| )(?:(?:pour le|pour|le|ce) )?(demain|dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)(?: prochain)?(?: (matin|apres midi))?(?= |$)/u;

const sectors: Readonly<Record<string, Conventionnement>> = {
  "secteur 1": "secteur-1",
  "secteur 2": "secteur-2",
  "secteur 2 optam": "secteur-2-optam",
  "non conventionne": "non-conventionne",
};
const weekdays: Readonly<Record<string, 0 | 1 | 2 | 3 | 4 | 5 | 6>> = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6 };

const normalise = (text: string): string =>
  text.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function whenFrom(word: string, part: string | undefined): DemoWhen {
  const weekday = weekdays[word];
  const day: DemoDay = weekday === undefined ? { kind: "tomorrow" } : { kind: "weekday", weekday };
  return { day, part: part === undefined || part === "matin" ? "morning" : "afternoon" };
}

export function demoSearchIntent(text: string): DemoSearchIntent | undefined {
  const request = opening.exec(normalise(text))?.[1];
  if (request === undefined) return undefined;
  const body = request.replace(tail, "");
  const placeMatch = place.exec(body);
  if (placeMatch === null) return undefined;
  const postalCode = placeMatch[2] ?? `750${(placeMatch[1] ?? "").padStart(2, "0")}`;
  let rest = body.replace(place, " ");
  const conventionnement = sectors[sector.exec(rest)?.[1] ?? ""];
  rest = rest.replace(sector, " ");
  const timeMatch = time.exec(rest);
  rest = rest.replace(time, " ").replace(/ +/gu, " ").trim();
  const specialty = resolveSpecialty(rest)?.label;
  if (specialty === undefined) return undefined;
  const filters: DirectoryFilters = { specialty, postalCode, ...(conventionnement === undefined ? {} : { conventionnement }) };
  return timeMatch?.[1] === undefined ? { filters } : { filters, when: whenFrom(timeMatch[1], timeMatch[2]) };
}
