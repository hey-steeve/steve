import type { CallScript } from "./call-script.ts";

export const confirmedScript: CallScript = {
  id: "script-confirmed",
  turns: [
    { speaker: "steve", text: "Hello, I am calling to book a slot for a patient." },
    { speaker: "partner", text: "We have a slot tomorrow at 10:00." },
    { speaker: "steve", text: "Perfect, please confirm it." },
    { speaker: "partner", text: "Confirmed." },
  ],
  result: {
    kind: "confirmed",
    confirmationId: "confirmation-001",
    slot: {
      startsAt: "2026-12-01T10:00:00+01:00",
      endsAt: "2026-12-01T10:30:00+01:00",
    },
  },
};

export const declinedScript: CallScript = {
  id: "script-declined",
  turns: [
    { speaker: "steve", text: "Hello, I am calling to book a slot for a patient." },
    { speaker: "partner", text: "Sorry, we are fully booked." },
  ],
  result: { kind: "declined" },
};

export const noAnswerScript: CallScript = {
  id: "script-no-answer",
  turns: [
    { speaker: "steve", text: "Hello, is anyone there?" },
    { speaker: "partner", text: "(the line rings, nobody picks up)" },
  ],
  result: { kind: "no-answer" },
};
