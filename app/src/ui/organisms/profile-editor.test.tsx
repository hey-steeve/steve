// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LocaleProvider } from "../../i18n";
import { useProfileMemory } from "../../profile/use-profile-memory";
import { ProfileEditor } from "./profile-editor";

afterEach(cleanup);

function EditorWithMemory({ source }: { source: "scripted" | "live" }) {
  const { memory, feedback, clearFeedback, addPreference, addNote } = useProfileMemory();
  return (
    <ProfileEditor
      declaredHistory={memory.declaredHistory}
      situation={memory.identity.situation}
      source={source}
      feedback={feedback}
      onClearFeedback={clearFeedback}
      onAddPreference={addPreference}
      onAddNote={addNote}
    />
  );
}

function view(source: "scripted" | "live" = "scripted") {
  render(<LocaleProvider locale="en"><EditorWithMemory source={source} /></LocaleProvider>);
  return within(screen.getByRole("region", { name: "Profile sections" }));
}

it("keeps rejected preference input, clears saved input and dismisses feedback when toggling the editor", () => {
  const editor = view();
  const toggle = editor.getByRole("button", { name: "Edit my profile", expanded: false });
  fireEvent.click(toggle);
  const form = within(editor.getByRole("region", { name: "Edit my profile" }));
  const input = form.getByRole<HTMLInputElement>("textbox", { name: "Add a preference" });
  const save = form.getByRole("button", { name: "Save preference" });

  fireEvent.input(input, { target: { value: "   " } });
  fireEvent.click(save);
  expect(editor.getByRole("alert").textContent).toBe("Enter valid text before saving.");
  expect(input.value).toBe("   ");

  const preference = "Appointments on Tuesdays";
  fireEvent.input(input, { target: { value: preference } });
  fireEvent.click(save);
  expect(editor.getByRole("status").textContent).toBe("Preference added.");
  expect(editor.queryByRole("alert")).toBeNull();
  expect(input.value).toBe("");

  fireEvent.click(toggle);
  expect(editor.queryByRole("status")).toBeNull();
  fireEvent.click(toggle);
  const reopened = within(editor.getByRole("region", { name: "Edit my profile" }));
  const duplicate = reopened.getByRole<HTMLInputElement>("textbox", { name: "Add a preference" });
  fireEvent.input(duplicate, { target: { value: preference } });
  fireEvent.click(reopened.getByRole("button", { name: "Save preference" }));
  expect(editor.getByRole("alert").textContent).toBe("This preference is already saved.");
  expect(duplicate.value).toBe(preference);
});

it("saves a declared note and shows it when switching to history", () => {
  const editor = view();
  fireEvent.click(editor.getByRole("button", { name: "Edit my profile" }));
  const form = within(editor.getByRole("region", { name: "Edit my profile" }));
  const input = form.getByRole<HTMLTextAreaElement>("textbox", { name: "Add a declared note" });
  const note = "Follow-up planned for Tuesday.";
  fireEvent.input(input, { target: { value: note } });
  fireEvent.click(form.getByRole("button", { name: "Add note" }));
  expect(editor.getByRole("status").textContent).toBe("Declared note saved.");
  expect(input.value).toBe("");

  fireEvent.click(editor.getByRole("button", { name: "Declared history" }));
  const history = within(editor.getByRole("region", { name: "Declared history" }));
  expect(history.getByText(note)).toBeDefined();
  expect(editor.queryByRole("status")).toBeNull();
  expect(editor.queryByRole("region", { name: "Edit my profile" })).toBeNull();
});

it.each([
  ["scripted", 1],
  ["live", 0],
] as const)("expands the initially collapsed %s history with practitioner details and provenance", (source, demoCount) => {
  const editor = view(source);
  const toggle = editor.getByRole("button", { name: "Declared history", expanded: false });
  expect(editor.queryByRole("region", { name: "Declared history" })).toBeNull();

  fireEvent.click(toggle);
  const panel = editor.getByRole("region", { name: "Declared history" });
  expect(editor.getByRole("button", { name: "Declared history", expanded: true })).toBe(toggle);
  expect(toggle.getAttribute("aria-controls")).toBe(panel.id);
  const history = within(panel);
  expect(history.getByText("Information you shared, recorded without medical interpretation.")).toBeDefined();
  const practitioner = history.getByText("Céleste Vandroux · ophtalmologue").closest("li");
  if (!practitioner) throw new Error("Missing practitioner history entry");
  expect(within(practitioner).getByText("Seen 2025-10-22 · Contrôle de la vue")).toBeDefined();
  expect(history.queryAllByText("Demo")).toHaveLength(demoCount);

  fireEvent.click(toggle);
  expect(editor.getByRole("button", { name: "Declared history", expanded: false })).toBe(toggle);
  expect(editor.queryByRole("region", { name: "Declared history" })).toBeNull();
});
