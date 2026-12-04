import type { ObservationFlag } from "@steve/shared";

/** DRAFT wording. Spidey reviews it before merge. Hedged, preventive, no diagnosis. */
export const possibleReadingDrafts = [
  "A result flagged high by the lab can have several causes. A health professional can help read it.",
  "Test preparation and recent habits can also change a result.",
  "A result flagged low by the lab can have several causes. A health professional can help read it.",
  "Test preparation and recent habits can also change a result.",
  "A result flagged normal by the lab is one point in time. Following it over time gives more context.",
] as const;

export const possibleReadingTexts: Readonly<
  Record<ObservationFlag, readonly string[]>
> = {
  H: [possibleReadingDrafts[0], possibleReadingDrafts[1]],
  L: [possibleReadingDrafts[2], possibleReadingDrafts[3]],
  N: [possibleReadingDrafts[4]],
};
