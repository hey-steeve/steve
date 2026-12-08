import { demoHistory } from "../community/demo";
import type { CatalogKey } from "../i18n";

type Translate = (key: CatalogKey) => string;

export function historyTeam(team: string, t: Translate): string {
  if (team === "solo") return t("profile.challenges.solo");
  const count = /^team of (\d+)$/.exec(team)?.[1];
  if (count) return t("profile.challenges.teamSize").replace("{count}", count);
  const names = /^with (.+)$/.exec(team)?.[1];
  return names ? t("profile.challenges.team").replace("{names}", names) : team;
}

export function challengeHistory(t: Translate) {
  return demoHistory.map(({ title, team, berries, endedOn }) => ({
    id: `${endedOn}:${title}`, title, team: historyTeam(team, t), berries,
  }));
}
