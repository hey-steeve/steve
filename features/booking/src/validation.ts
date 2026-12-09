import type {
  AppointmentRequest,
  AppointmentWindow,
  PractitionerCandidate,
} from "./index.ts";

export function copyValidRequest(request: AppointmentRequest): AppointmentRequest {
  if (!isRecord(request)) {
    throw new TypeError("Invalid appointment request");
  }

  const requestId = request.requestId;

  if (!isNonEmptyString(requestId)) {
    throw new TypeError("Invalid appointment request");
  }

  const window = snapshotWindow(request.requestedWindow);

  if (window === undefined) {
    throw new TypeError("Invalid requested appointment window");
  }

  return { requestId, requestedWindow: window };
}

export function copyValidCandidate(
  candidate: PractitionerCandidate,
): PractitionerCandidate {
  if (!isRecord(candidate)) {
    throw new TypeError("Invalid practitioner candidate");
  }

  const practitionerId = candidate.practitionerId;
  const displayName = candidate.displayName;
  const specialty = candidate.specialty;

  if (
    !isNonEmptyString(practitionerId) ||
    !isNonEmptyString(displayName) ||
    (specialty !== undefined && !isNonEmptyString(specialty))
  ) {
    throw new TypeError("Invalid practitioner candidate");
  }

  return {
    practitionerId,
    displayName,
    ...(specialty === undefined ? {} : { specialty }),
  };
}

export function isValidWindow(value: unknown): value is AppointmentWindow {
  return snapshotWindow(value) !== undefined;
}

/** Reads each field once, validates the values read, and returns them as a copy. */
export function snapshotWindow(value: unknown): AppointmentWindow | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const startsAt = value["startsAt"];
  const endsAt = value["endsAt"];

  if (
    !isTimestampWithTimezone(startsAt) ||
    !isTimestampWithTimezone(endsAt) ||
    !(Date.parse(startsAt) < Date.parse(endsAt))
  ) {
    return undefined;
  }

  return { startsAt, endsAt };
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function copyRequest(request: AppointmentRequest): AppointmentRequest {
  return {
    requestId: request.requestId,
    requestedWindow: copyWindow(request.requestedWindow),
  };
}

export function copyPractitioner(
  practitioner: PractitionerCandidate,
): PractitionerCandidate {
  const practitionerId = practitioner.practitionerId;
  const displayName = practitioner.displayName;
  const specialty = practitioner.specialty;
  return {
    practitionerId,
    displayName,
    ...(specialty === undefined ? {} : { specialty }),
  };
}

export function copyWindow(window: AppointmentWindow): AppointmentWindow {
  return {
    startsAt: window.startsAt,
    endsAt: window.endsAt,
  };
}

function isTimestampWithTimezone(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    isCalendarDate(value)
  );
}

function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);

  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const max = daysInMonth[month - 1];

  return max !== undefined && day >= 1 && day <= max;
}
