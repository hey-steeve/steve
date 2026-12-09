import { describe, expect, it } from "vitest";
import { directoryIntent } from "../app/api/chat/directory-intent";
import { demoSearchIntent, type DemoWhen } from "./demo-search-intent";

const gp = "Médecine générale";
const thursday: DemoWhen = { day: { kind: "weekday", weekday: 4 }, part: "morning" };
const tomorrowPm: DemoWhen = { day: { kind: "tomorrow" }, part: "afternoon" };

describe("demoSearchIntent positives", () => {
  it.each<[string, string, string, string | undefined, DemoWhen | undefined]>([
    ["Trouve-moi un médecin généraliste à Paris 11e, secteur 1, pour jeudi matin", gp, "75011", "secteur-1", thursday],
    ["Je voudrais trouver un généraliste 75011, secteur 2", gp, "75011", "secteur-2", undefined],
    ["Peux-tu me trouver un cardiologue à Paris 1er", "Cardiologie et maladies vasculaires", "75001", undefined, undefined],
    ["Bonjour, tu peux chercher un ophtalmo dans le 75018 pour demain après-midi", "Ophtalmologie", "75018", undefined, tomorrowPm],
    ["TROUVE-MOI UN GÉNÉRALISTE À PARIS 11E", gp, "75011", undefined, undefined],
    ["Trouve moi un généraliste à Paris 11e", gp, "75011", undefined, undefined],
    ["Trouve moi un généraliste à Paris 11e", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste près d’un 75011", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11 e", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11ème", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11eme", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11e s'il te plaît", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11e stp", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11e, non conventionné", gp, "75011", "non-conventionne", undefined],
    ["Trouve-moi un généraliste à Paris 11e jeudi prochain", gp, "75011", undefined, thursday],
    ["Trouve-moi un généraliste à Paris 11ᵉ", gp, "75011", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 1ᵉʳ", gp, "75001", undefined, undefined],
    ["Trouve-moi un généraliste à Paris 11e !!!", gp, "75011", undefined, undefined],
  ])("%s", (text, specialty, postalCode, conventionnement, when) => {
    const intent = demoSearchIntent(text);
    expect(intent?.filters).toEqual({ specialty, postalCode, ...(conventionnement === undefined ? {} : { conventionnement }) });
    expect(intent?.when).toEqual(when);
    expect(JSON.stringify(intent)).not.toContain("maxDistanceKm");
  });

  it("matches the Cherche-moi dermatologue example", () => {
    expect(demoSearchIntent("Cherche-moi une dermatologue à Paris 12e")?.filters.postalCode).toBe("75012");
  });
});

describe("demoSearchIntent negatives", () => {
  it.each([
    "J'ai mal à la tête depuis hier",
    "Trouve-moi un restaurant à Paris 11e",
    "Trouve-moi un médecin",
    "Trouve-moi un médecin à Paris 11e",
    "J'ai une douleur à la poitrine, trouve-moi un généraliste à Paris 11e",
    "Trouve-moi un généraliste à Paris 11e et dis-moi ce que j'ai",
    "Trouve-moi un médecin généraliste à Paris 11e et dis-moi ce que j'ai",
    "Trouve-moi un médecin généraliste à Paris 11e pour mon mal de dos",
    "Trouve-moi une dermatologue à Paris 12e qui soigne mon eczéma",
    "Trouve-moi un généraliste à Paris 21e",
    "Trouve-moi un généraliste à Lyon",
    "Trouve-moi un généraliste à Paris",
    "Trouve-moi un généraliste à Paris 11e, secteur 3",
    "Trouve-moi un généraliste à Paris 11e à Paris 12e",
    "Annule mon rendez-vous de jeudi",
    "Find me a GP in Paris 11th",
    "",
    "   \n ",
    "Trouve-moi un généraliste à Paris 11e pour jeudi soir",
    "Trouve-moi un généraliste à Paris 11e مع طبيب",
    "Trouve-moi un généraliste à Paris 11e пожалуйста срочно",
    "Trouve-moi un généraliste à Paris 11e 请尽快",
  ])("%j", (text) => {
    expect(demoSearchIntent(text)).toBeUndefined();
  });
});

describe("differential with directoryIntent", () => {
  it.each([
    "Trouve-moi un généraliste près du 75011",
    "Trouve-moi un généraliste dans le 75011",
    "Trouve-moi un généraliste autour du 75011",
    "Trouve-moi un généraliste vers 75011",
    "Trouve-moi un généraliste 75011 juste en secteur 1",
    "Trouve-moi un généraliste 75011 non conventionné",
    "Peux-tu me trouver un cardiologue 75012",
    "Je cherche un dermatologue à 75012 secteur 2 optam",
    "Bonjour, pourrais-tu chercher une gynécologue près de 75015",
  ])("%s", (text) => {
    const reference = directoryIntent([{ role: "user", content: text }]);
    expect(typeof reference).toBe("object");
    expect(demoSearchIntent(text)?.filters).toEqual(reference);
  });
});
