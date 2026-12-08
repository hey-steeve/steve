"use client";

declare module "react" {
  interface CSSProperties {
    "--ui-segmented-control-count"?: number;
    "--ui-segmented-control-index"?: number;
  }
}

type SegmentedControlProps<Id extends string> = {
  label: string;
  options: readonly { id: Id; label: string; count?: number }[];
  selected: NoInfer<Id> | null;
  onSelect: (id: Id) => void;
  variant?: "segments" | "chips";
};

export function SegmentedControl<Id extends string>({
  label, options, selected, onSelect, variant = "segments",
}: SegmentedControlProps<Id>) {
  const active = options.findIndex(({ id }) => id === selected);
  return (
    <div
      className={`ui-segmented-control ui-segmented-control--${variant}`}
      role="tablist"
      aria-label={label}
      data-inactive={active < 0 || undefined}
      style={{
        "--ui-segmented-control-count": Math.max(options.length, 1),
        "--ui-segmented-control-index": Math.max(active, 0),
      }}
    >
      {variant === "segments" && <span className="ui-segmented-control__thumb" aria-hidden="true" />}
      {options.map(({ id, label: optionLabel, count }) => (
        <button
          key={id}
          type="button"
          className="ui-segmented-control__tab"
          role="tab"
          aria-selected={id === selected}
          onClick={() => onSelect(id)}
        >
          {optionLabel}
          {variant === "chips" && count !== undefined && (
            <>
              {" "}
              <span className="ui-segmented-control__count">{count}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
