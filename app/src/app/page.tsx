import { getLocale, getT } from "../i18n/server";
import { parisDay } from "../server/agenda/agenda-read";
import { getDemoRuntime } from "../server/demo/demo-runtime";
import { demoPatientFirstName } from "../server/demo/home-name";
import { readHomeView } from "../server/home/home-read";
import type { HomeData } from "./home-data";
import { HomeScreen } from "./home-screen";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  let data: HomeData;
  try {
    data = await readHomeView(getDemoRuntime());
  } catch {
    const error = { status: "error" } as const;
    data = { today: parisDay(new Date()), week: error, next: error, documents: error, inbox: error };
  }
  return <HomeScreen data={data} firstName={demoPatientFirstName()} locale={locale} t={t} />;
}
