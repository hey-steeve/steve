"use client";

import { useId, useRef } from "react";
import { Button, Icon, Text } from "../atoms";

type SearchFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  clearLabel: string;
};

export function SearchField({ label, value, onChange, placeholder, onSubmit, clearLabel }: SearchFieldProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="ui-search-field">
      <label htmlFor={id}><Text variant="label">{label}</Text></label>
      <div className="ui-search-field__control">
        <Icon name="search" />
        <input
          id={id} ref={inputRef} type="search" value={value} placeholder={placeholder}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && onSubmit && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!event.repeat) onSubmit();
            }
          }}
        />
        {value !== "" && (
          <Button variant="secondary" onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}>{clearLabel}</Button>
        )}
      </div>
    </div>
  );
}
