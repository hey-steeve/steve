import type { ComponentProps, Ref } from "react";
import { Button, Text } from "../atoms";
import { ChallengeSheet } from "./challenge-sheet";

type Field = {
  label: string;
  placeholder: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
};

type CreateSheetProps = Pick<ComponentProps<typeof ChallengeSheet>, "title" | "closeLabel" | "onClose"> & {
  name: Field;
  goal: Field;
  nameRef?: Ref<HTMLInputElement>;
  groups: readonly {
    id: string;
    label: string;
    options: readonly { id: string | number; label: string; pressed: boolean; onSelect: () => void }[];
  }[];
  note: string;
  error?: string | undefined;
  submitLabel: string;
  onSubmit: () => void;
};

export function CreateSheet({ name, goal, nameRef, groups, note, error, submitLabel, onSubmit, ...sheet }: CreateSheetProps) {
  return (
    <ChallengeSheet {...sheet}>
      <form className="ui-create-sheet" onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}>
        {[{ id: "name", field: name, ref: nameRef }, { id: "goal", field: goal }].map(({ id, field, ref }) => (
          <label key={id}>
            <Text variant="label">{field.label}</Text>
            <input ref={ref} value={field.value} maxLength={field.maxLength} placeholder={field.placeholder}
              onChange={(event) => field.onChange(event.currentTarget.value)} />
          </label>
        ))}
        {groups.map(({ id, label, options }) => (
          <fieldset key={id}>
            <legend><Text variant="label">{label}</Text></legend>
            <div className="ui-create-sheet__options">
              {options.map((option) => (
                <Button key={option.id} variant="secondary" aria-pressed={option.pressed} onClick={option.onSelect}>
                  {option.label}
                </Button>
              ))}
            </div>
          </fieldset>
        ))}
        <p><Text variant="caption">{note}</Text></p>
        {error && <p className="ui-create-sheet__error" role="alert">{error}</p>}
        <Button type="submit">{submitLabel}</Button>
      </form>
    </ChallengeSheet>
  );
}
