import { randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { agendaLimits } from "@steve/agenda";
import type {
  AppointmentLocation,
  AppointmentStorage,
  ConfirmedAppointment,
} from "@steve/agenda";
import { writeAllSync } from "./action-log-file.ts";

type Record_ = Record<string, unknown>;

function isRecord(value: unknown): value is Record_ {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasKeys(value: Record_, required: readonly string[], optional: readonly string[] = []) {
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

function parseLocation(value: unknown): AppointmentLocation | undefined {
  if (!isRecord(value)) return undefined;
  if (value["kind"] === "physical") {
    const address = value["address"];
    if (hasKeys(value, ["kind", "address"]) && typeof address === "string") {
      return { kind: "physical", address };
    }
    return undefined;
  }
  if (value["kind"] === "remote" && hasKeys(value, ["kind"], ["label"])) {
    const label = value["label"];
    if (label === undefined) return { kind: "remote" };
    if (typeof label === "string") return { kind: "remote", label };
  }
  return undefined;
}

function parseAppointment(value: unknown): ConfirmedAppointment | undefined {
  if (!isRecord(value) || !hasKeys(value, ["id", "confirmation", "practitioner", "startsAt", "endsAt", "location"])) {
    return undefined;
  }
  const { id, confirmation, practitioner, startsAt, endsAt } = value;
  if (
    typeof id !== "string" ||
    typeof startsAt !== "string" ||
    typeof endsAt !== "string" ||
    !isRecord(confirmation) ||
    !hasKeys(confirmation, ["status", "reference"]) ||
    confirmation["status"] !== "confirmed" ||
    typeof confirmation["reference"] !== "string" ||
    !isRecord(practitioner) ||
    !hasKeys(practitioner, ["name"]) ||
    typeof practitioner["name"] !== "string"
  ) {
    return undefined;
  }
  const location = parseLocation(value["location"]);
  if (location === undefined) return undefined;
  return {
    id,
    confirmation: { status: "confirmed", reference: confirmation["reference"] },
    practitioner: { name: practitioner["name"] },
    startsAt,
    endsAt,
    location,
  };
}

function isMissing(error: unknown): boolean {
  return isRecord(error) && error["code"] === "ENOENT";
}

function readAppointments(path: string): ConfirmedAppointment[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return [];
    throw new Error("appointment file: unreadable");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("appointment file: corrupt");
  }
  if (!Array.isArray(parsed)) throw new Error("appointment file: corrupt");
  const appointments: ConfirmedAppointment[] = [];
  const ids = new Set<string>();
  for (const raw of parsed) {
    const appointment = parseAppointment(raw);
    if (appointment === undefined) throw new Error("appointment file: invalid entry");
    if (ids.has(appointment.id)) throw new Error("appointment file: duplicate id");
    ids.add(appointment.id);
    appointments.push(appointment);
  }
  return appointments;
}

function fsyncDirectory(dir: string): void {
  try {
    const fd = openSync(dir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (isRecord(error) && (error["code"] === "EINVAL" || error["code"] === "EPERM")) return;
    throw error;
  }
}

function writeAppointments(path: string, appointments: readonly ConfirmedAppointment[]): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `.${basename(path)}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`);
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeAllSync(fd, JSON.stringify(appointments));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  fsyncDirectory(dir);
}

/**
 * File-backed appointment storage. Single process, single writer. There is no
 * lock across processes: each write reads the whole file, then replaces it, so
 * a lost update is possible with two writers.
 */
export function createFileAppointmentStorage(options: {
  readonly path: string;
  readonly maxEntries?: number;
}): AppointmentStorage {
  const { path } = options;
  const maxEntries = options.maxEntries ?? agendaLimits.maximumConfigurableAppointments;
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError("appointment file: invalid maxEntries");
  }
  return {
    list: () => structuredClone(readAppointments(path)),
    get: (id) => structuredClone(readAppointments(path).find((item) => item.id === id)),
    create(appointment) {
      const appointments = readAppointments(path);
      if (appointments.some((item) => item.id === appointment.id)) {
        return { status: "already-exists" };
      }
      if (appointments.length >= maxEntries) {
        throw new Error("appointment file: full");
      }
      const copy = parseAppointment(structuredClone(appointment));
      if (copy === undefined) throw new Error("appointment file: invalid entry");
      writeAppointments(path, [...appointments, copy]);
      return { status: "created" };
    },
    delete(id) {
      const appointments = readAppointments(path);
      const found = appointments.find((item) => item.id === id);
      if (found === undefined) return { status: "not-found" };
      writeAppointments(
        path,
        appointments.filter((item) => item.id !== id),
      );
      return { status: "deleted", appointment: structuredClone(found) };
    },
  };
}
