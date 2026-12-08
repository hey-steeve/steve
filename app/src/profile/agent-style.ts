import type { CatalogKey } from "../i18n";

type Translate = (key: CatalogKey) => string;

export const agentStyleStorageKey = "steve.agent.style.v1";
const options = {
  address: ["tu", "vous"],
  tone: ["doux", "direct", "drole"],
  calls: ["soir", "samedi", "jamais"],
} as const;

type StyleKey = keyof typeof options;
export type AgentStyle = { readonly [Key in StyleKey]: (typeof options)[Key][number] };
export const defaultStyle: AgentStyle = { address: "tu", tone: "doux", calls: "soir" };

export function parseAgentStyle(raw: string | null): AgentStyle {
  if (raw === null) return defaultStyle;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaultStyle;

    const pick = <Key extends StyleKey>(key: Key, allowed: readonly AgentStyle[Key][]): AgentStyle[Key] => {
      const stored: unknown = Reflect.get(parsed, key);
      return allowed.find((value) => value === stored) ?? defaultStyle[key];
    };

    return {
      address: pick("address", options.address),
      tone: pick("tone", options.tone),
      calls: pick("calls", options.calls),
    };
  } catch {
    return defaultStyle;
  }
}

export function previewLine({ address, tone }: AgentStyle, t: Translate) {
  return t(`profile.agentStyle.preview.${tone}.${address}`);
}

export function agentStyleGroups(
  style: AgentStyle,
  t: Translate,
  choose: <Key extends StyleKey>(key: Key, value: AgentStyle[Key]) => void,
  callsLockedTag?: string,
) {
  function group<Key extends StyleKey>(key: Key, values: readonly AgentStyle[Key][], lockedTag?: string) {
    return {
      id: key,
      label: t(`profile.agentStyle.group.${key}`),
      options: values.map((value) => ({
        value,
        label: t(`profile.agentStyle.option.${value}`),
        onSelect: () => choose(key, value),
      })),
      selected: style[key],
      lockedTag,
    };
  }

  return [
    group("address", options.address),
    group("tone", options.tone),
    group("calls", options.calls, callsLockedTag),
  ];
}
