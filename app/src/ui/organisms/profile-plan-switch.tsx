"use client";

import type { ReactNode } from "react";
import { Button, Text } from "../atoms";

type ProfilePlanSwitchProps<PlanId extends string> = {
  label: string;
  plan: PlanId;
  options: readonly { id: PlanId; label: string; logo?: ReactNode }[];
  onSelect: (plan: PlanId) => void;
};

export function ProfilePlanSwitch<PlanId extends string>({
  label, plan, options, onSelect,
}: ProfilePlanSwitchProps<PlanId>) {
  return (
    <section className="ui-profile-plan-switch" aria-label={label}>
      <Text variant="caption">{label}</Text>
      <div className="ui-profile-plan-switch__options" role="radiogroup" aria-label={label}>
        {options.map(({ id, label: optionLabel, logo }) => (
          <Button key={id} variant="secondary" role="radio" aria-checked={plan === id} onClick={() => onSelect(id)}>
            {logo}
            {optionLabel}
          </Button>
        ))}
      </div>
    </section>
  );
}
