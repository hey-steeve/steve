"use client";

import { locales, useLocale, useT } from "../../i18n";
import { Button, CardSurface, Heading, ProvenanceTag, Text } from "../atoms";

type ProfileDetailsProps = {
  identity: {
    givenName: string;
    familyName: string;
    ageYears: number;
    children: readonly { givenName: string; ageYears: number }[];
  };
  planLabel: string;
  source: "scripted" | "live";
  preferences: readonly string[];
  onRemovePreference: (value: string) => void;
  onLocaleChange: (value: string) => void;
};

export function ProfileDetails({
  identity, planLabel, source, preferences, onRemovePreference, onLocaleChange,
}: ProfileDetailsProps) {
  const locale = useLocale();
  const t = useT();
  const number = new Intl.NumberFormat(locale);
  const initials = [identity.givenName, identity.familyName]
    .map((name) => [...name.trim()][0] ?? "")
    .join("")
    .toLocaleUpperCase(locale);
  const age = (years: number) => t(years === 1 ? "profile.age.one" : "profile.age.other")
    .replace("{age}", number.format(years));

  return (
    <>
      <section className="ui-profile-details" aria-label={t("profile.identity")}>
        <CardSurface>
          <div className="ui-profile-details__identity">
            <span className="ui-profile-details__initials" aria-hidden="true">{initials}</span>
            <div>
              <Heading level={2}>{identity.givenName} {identity.familyName}</Heading>
              <Text variant="caption">{age(identity.ageYears)} · {planLabel}</Text>
            </div>
            <img className="ui-profile-details__mascot" src="/mascot/profile-card.webp" alt="" width={600} height={600} />
          </div>
          <div><ProvenanceTag source={source} /></div>
        </CardSurface>
      </section>
      <section className="ui-profile-details" aria-label={t("profile.family")}>
        <CardSurface>
          <Heading level={2}>{t("profile.family")}</Heading>
          {identity.children.length === 0 ? <Text>{t("profile.family.empty")}</Text> : (
            <ul className="ui-profile-details__rows">
              {identity.children.map((child, index) => (
                <li key={index}>
                  <Text>{child.givenName}</Text>
                  <Text variant="caption">{age(child.ageYears)}</Text>
                </li>
              ))}
            </ul>
          )}
        </CardSurface>
      </section>
      <section className="ui-profile-details" aria-label={t("profile.preferences.title")}>
        <CardSurface>
          <Heading level={2}>{t("profile.preferences.title")}</Heading>
          <label className="ui-profile-details__locale">
            <Text variant="label">{t("profile.language")}</Text>
            <select value={locale} onChange={(event) => onLocaleChange(event.currentTarget.value)}>
              {locales.map((option) => (
                <option key={option} value={option}>{t(`locale.${option}`)}</option>
              ))}
            </select>
          </label>
          {preferences.length === 0 ? <Text>{t("profile.preferences.empty")}</Text> : (
            <ul className="ui-profile-details__rows" aria-label={t("profile.preferences.saved")}>
              {preferences.map((preference) => (
                <li key={preference}>
                  <Text>{preference}</Text>
                  <Button
                    variant="secondary"
                    aria-label={t("profile.preferences.removeNamed").replace("{preference}", () => preference)}
                    onClick={() => onRemovePreference(preference)}
                  >
                    {t("profile.preferences.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardSurface>
      </section>
    </>
  );
}
