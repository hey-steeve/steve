"use client";

import { useId, useState } from "react";
import { useT, type CatalogKey } from "../../i18n";
import { Button, CardSurface, Heading, ProvenanceTag, Text } from "../atoms";

type HistoryEntry =
  | { kind: "note"; text: string }
  | { kind: "visit"; practitioner: { name: string }; specialty: string; seenOn: string; reason: string };

type ProfileEditorProps = {
  declaredHistory: readonly HistoryEntry[];
  situation: string;
  source: "scripted" | "live";
  feedback: { kind: "ok" | "error"; key: CatalogKey } | null;
  onClearFeedback: () => void;
  onAddPreference: (value: string) => boolean;
  onAddNote: (value: string) => boolean;
};

export function ProfileEditor({
  declaredHistory, situation, source, feedback, onClearFeedback, onAddPreference, onAddNote,
}: ProfileEditorProps) {
  const t = useT();
  const id = useId();
  const [section, setSection] = useState<"history" | "edit" | null>(null);
  const [preference, setPreference] = useState("");
  const [note, setNote] = useState("");

  function toggleSection(next: "history" | "edit") {
    setSection((current) => current === next ? null : next);
    onClearFeedback();
  }

  return (
    <section className="ui-profile-editor" aria-label={t("profile.sections")}>
      <CardSurface>
        <div className="ui-profile-editor__actions">
          <Button
            variant="secondary"
            leadingIcon="calendar"
            aria-expanded={section === "history"}
            aria-controls={section === "history" ? `${id}-history` : undefined}
            onClick={() => toggleSection("history")}
          >
            {t("profile.history.title")}
          </Button>
          <Button
            leadingIcon="plus"
            aria-expanded={section === "edit"}
            aria-controls={section === "edit" ? `${id}-edit` : undefined}
            onClick={() => toggleSection("edit")}
          >
            {t("profile.edit")}
          </Button>
        </div>
        {section === "history" ? (
          <section id={`${id}-history`} className="ui-profile-editor__panel" aria-label={t("profile.history.title")}>
            <div className="ui-profile-editor__actions">
              <Heading level={2}>{t("profile.history.title")}</Heading>
              <ProvenanceTag source={source} />
            </div>
            <Text variant="caption">{t("profile.history.description")}</Text>
            {declaredHistory.length === 0 ? <Text>{t("profile.history.empty")}</Text> : (
              <ul className="ui-profile-editor__history">
                {declaredHistory.map((entry, index) => (
                  <li key={index}>
                    {entry.kind === "note" ? <Text>{entry.text}</Text> : (
                      <>
                        <Text>{entry.practitioner.name} · {entry.specialty}</Text>
                        <Text variant="caption">
                          {t("profile.history.seen").replace("{date}", () => entry.seenOn)} · {entry.reason}
                        </Text>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
        {section === "edit" ? (
          <section id={`${id}-edit`} className="ui-profile-editor__panel" aria-label={t("profile.edit")}>
            <Heading level={2}>{t("profile.edit")}</Heading>
            <Text variant="caption">{situation}</Text>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (onAddPreference(preference)) setPreference("");
            }}>
              <label>
                <Text variant="label">{t("profile.preferences.add")}</Text>
                <input value={preference} placeholder={t("profile.preferences.placeholder")}
                  onChange={(event) => setPreference(event.currentTarget.value)} />
              </label>
              <Button type="submit">{t("profile.preferences.save")}</Button>
            </form>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (onAddNote(note)) setNote("");
            }}>
              <label>
                <Text variant="label">{t("profile.note.label")}</Text>
                <textarea value={note} placeholder={t("profile.note.placeholder")}
                  onChange={(event) => setNote(event.currentTarget.value)} />
              </label>
              <Button type="submit" variant="secondary">{t("profile.note.add")}</Button>
            </form>
          </section>
        ) : null}
        {feedback ? <p role={feedback.kind === "error" ? "alert" : "status"}>{t(feedback.key)}</p> : null}
      </CardSurface>
    </section>
  );
}
