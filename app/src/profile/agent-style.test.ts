import { expect, it } from "vitest";
import { createTranslator } from "../i18n";
import { defaultStyle, parseAgentStyle, previewLine, type AgentStyle } from "./agent-style";

it.each([null, "{", "null", "[]", "false"])("uses defaults for absent or unusable storage (%s)", (stored) => {
  expect(parseAgentStyle(stored)).toEqual({ address: "tu", tone: "doux", calls: "soir" });
});

it.each([
  ['{"address":"vous","tone":"drole","calls":"samedi"}', { address: "vous", tone: "drole", calls: "samedi" }],
  ['{"address":"formal","tone":"direct","calls":"jamais"}', { address: "tu", tone: "direct", calls: "jamais" }],
  ['{"address":"vous","tone":"unknown","calls":true}', { address: "vous", tone: "doux", calls: "soir" }],
  ['{"tone":"direct"}', { address: "tu", tone: "direct", calls: "soir" }],
])("preserves valid choices and resets invalid or missing fields in %s", (stored, expected) => {
  expect(parseAgentStyle(stored)).toEqual(expected);
});

const previews = [
  ["doux", "tu", "Does that work?", "Ça te convient ?"],
  ["doux", "vous", "Would that suit you?", "Cela vous conviendrait-il ?"],
  ["direct", "tu", "I’ll remind you the day before.", "Je te le rappellerai la veille."],
  ["direct", "vous", "I will remind you the day before.", "Je vous le rappellerai la veille."],
  ["drole", "tu", "Your calendar can relax now.", "Ton agenda peut souffler."],
  ["drole", "vous", "Your calendar and I are counting on you.", "Votre agenda et moi comptons sur vous."],
] as const satisfies readonly [AgentStyle["tone"], AgentStyle["address"], string, string][];

it.each(previews)("previews %s with %s in English and French", (tone, address, en, fr) => {
  const style = { ...defaultStyle, tone, address };
  expect(previewLine(style, createTranslator("en"))).toContain(en);
  expect(previewLine(style, createTranslator("fr"))).toContain(fr);
});
