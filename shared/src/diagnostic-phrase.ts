// PLACEHOLDER. Method not approved by Spidey. Word-sequence match, no regex, no model.
const diagnosticPhrases: readonly (readonly string[])[] = [
  ["you", "have"],
  ["diagnosis", "of"],
  ["diagnosed", "with"],
  ["souffrez", "de"],
  ["vous", "avez"],
  ["diagnostic", "de"],
  ["you", "suffer", "from"],
];

function words(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const char of text.normalize("NFKC").toLowerCase()) {
    if (char.toLowerCase() !== char.toUpperCase() || char === "'") {
      current += char;
    } else if (current !== "") {
      out.push(current);
      current = "";
    }
  }
  if (current !== "") out.push(current);
  return out;
}

export function findDiagnosticPhrase(text: string): string | undefined {
  const tokens = words(text);
  return diagnosticPhrases
    .find((phrase) =>
      tokens.some((_, i) => phrase.every((w, k) => tokens[i + k] === w)),
    )
    ?.join(" ");
}
