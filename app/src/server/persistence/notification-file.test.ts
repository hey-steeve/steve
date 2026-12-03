import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNotificationService, followUpState, reminderLimits } from "@steve/reminders";
import type { NotificationStorage } from "@steve/reminders";
import type { NewActionLogEntry, Notification } from "@steve/shared";
import { createFileNotificationStorage } from "./notification-file.ts";

const make = (id: string, dueAt = "2026-01-01T00:00:00.000Z"): Notification => ({
  id,
  appointmentId: "a",
  kind: "reminder-before",
  dueAt,
  text: "t",
  state: { status: "pending" },
});

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "notif-"));
  path = join(dir, "data", "notifications.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("createFileNotificationStorage", () => {
  it("round trips, reads a missing file as empty and uses private modes", async () => {
    const storage = createFileNotificationStorage({ path });
    expect(await storage.list()).toEqual([]);
    expect(await storage.create(make("a"))).toBe("created");
    expect(await storage.get("a")).toEqual(make("a"));
    expect(await storage.get("zz")).toBeNull();
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "data")).mode & 0o777).toBe(0o700);
  });

  it("refuses a duplicate id and a full file", async () => {
    const storage = createFileNotificationStorage({ path, maxEntries: 2 });
    await storage.create(make("a"));
    expect(await storage.create(make("a"))).toBe("duplicate");
    await storage.create(make("b"));
    expect(await storage.create(make("c"))).toBe("full");
    expect((await storage.list()).length).toBe(2);
  });

  it.each([0, -1, 1.5, Number.NaN, reminderLimits.storedReminders + 1])(
    "rejects maxEntries %s",
    (maxEntries) => {
      expect(() => createFileNotificationStorage({ path, maxEntries })).toThrow(RangeError);
    },
  );

  it("accepts the maximum maxEntries", () => {
    expect(() =>
      createFileNotificationStorage({ path, maxEntries: reminderLimits.storedReminders }),
    ).not.toThrow();
  });

  it("orders by dueAt then id", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("b", "2026-01-02T00:00:00.000Z"));
    await storage.create(make("c", "2026-01-01T00:00:00.000Z"));
    await storage.create(make("a", "2026-01-02T00:00:00.000Z"));
    expect((await storage.list()).map((n) => n.id)).toEqual(["c", "a", "b"]);
  });

  it("stores the id it checked on create when an id getter changes between reads", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("a"));
    const ids = ["fresh", "a"];
    let reads = 0;
    const changing: Notification = {
      ...make("x"),
      get id() {
        return ids[Math.min(reads++, ids.length - 1)] ?? "a";
      },
    };
    expect(await storage.create(changing)).toBe("created");
    expect((await storage.list()).map((n) => n.id).sort()).toEqual(["a", "fresh"]);
    expect((await storage.get("fresh"))?.id).toBe("fresh");
  });

  it("replaces with the id it checked when an id getter changes between reads", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("a"));
    const ids = ["a", "b"];
    let reads = 0;
    const changing: Notification = {
      ...make("x"),
      state: { status: "sent", sentAt: "2026-01-01T00:00:00.000Z" },
      get id() {
        return ids[Math.min(reads++, ids.length - 1)] ?? "b";
      },
    };
    expect(await storage.replace("a", "pending", changing)).toBe("updated");
    expect((await storage.list()).map((n) => [n.id, n.state.status])).toEqual([["a", "sent"]]);
  });

  it("checks the state on replace", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("a"));
    const sent: Notification = { ...make("a"), state: { status: "sent", sentAt: "2026-01-01T00:00:00.000Z" } };
    expect(await storage.replace("x", "pending", sent)).toBe("not-found");
    expect(await storage.replace("a", "sent", sent)).toBe("state-conflict");
    expect(await storage.replace("a", "pending", sent)).toBe("updated");
    expect(await storage.replace("a", "pending", sent)).toBe("state-conflict");
    expect(await storage.get("a")).toEqual(sent);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([sent]);
  });

  it("refuses a replace whose notification has another id", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("a"));
    await storage.create(make("b"));
    expect(await storage.replace("a", "pending", make("b"))).toBe("state-conflict");
    expect((await storage.list()).map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("orders by instant across offsets and leaves no temp file", async () => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("z", "2026-11-28T09:00:00.000Z"));
    await storage.create(make("y", "2026-11-28T10:00:00.000+02:00"));
    expect((await storage.list()).map((n) => n.id)).toEqual(["y", "z"]);
    expect(readdirSync(join(dir, "data"))).toEqual(["notifications.json"]);
  });

  it("returns copies", async () => {
    const storage = createFileNotificationStorage({ path });
    const item = make("a");
    await storage.create(item);
    Object.assign(item, { text: "changed" });
    const read = await storage.get("a");
    if (read !== null) Object.assign(read, { text: "mutated" });
    expect((await storage.get("a"))?.text).toBe("t");
  });

  it.each([
    ["corrupt JSON", "{nope"],
    ["a non-array", "{}"],
    ["an invalid entry", JSON.stringify([{ ...make("a"), state: { status: "weird" } }])],
    ["a duplicate id", JSON.stringify([make("a"), make("a")])],
  ])("throws on %s", async (_name, content) => {
    const storage = createFileNotificationStorage({ path });
    await storage.create(make("seed"));
    writeFileSync(path, content);
    await expect(storage.list()).rejects.toThrow();
    await expect(storage.create(make("b"))).rejects.toThrow();
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  it("keeps pending and sent notifications across a restart without resending", async () => {
    const logged: NewActionLogEntry[] = [];
    let time = new Date("2026-11-27T08:00:00.000Z");
    const build = (storage: NotificationStorage) =>
      createNotificationService({
        agendaSource: {
          getAppointment: async () => ({
            id: "apt_1",
            startAt: "2026-11-28T10:00:00.000Z",
            endAt: "2026-11-28T10:30:00.000Z",
          }),
        },
        storage,
        actionLog: {
          append: async (entry) => {
            logged.push(entry);
            return { ok: true, value: { ...entry, id: "l", seq: logged.length } };
          },
        },
        now: () => time,
      });
    const first = build(createFileNotificationStorage({ path }));
    expect((await first.planForAppointment({ appointmentId: "apt_1", minutesBefore: 60 })).ok).toBe(true);
    time = new Date("2026-11-28T09:00:00.000Z");
    await first.dispatchDue();

    const second = build(createFileNotificationStorage({ path }));
    const listed = await second.list();
    expect(listed.ok && listed.value.map((n) => [n.id, n.state.status])).toEqual([
      ["apt_1:reminder-before", "sent"],
      ["apt_1:done-question", "pending"],
    ]);
    const again = await second.dispatchDue();
    expect(again.ok && again.value.outcomes).toEqual([]);
    expect(logged.length).toBe(1);
    time = new Date("2026-11-28T10:30:00.000Z");
    const later = await second.dispatchDue();
    expect(later.ok && later.value.outcomes).toEqual([{ notificationId: "apt_1:done-question", outcome: "sent" }]);
    expect(logged.length).toBe(2);
  });

  it("keeps an answer across a restart and refuses a second answer", async () => {
    const logged: NewActionLogEntry[] = [];
    const time = new Date("2026-11-28T11:00:00.000Z");
    const build = () =>
      createNotificationService({
        agendaSource: { getAppointment: async () => null },
        storage: createFileNotificationStorage({ path }),
        actionLog: {
          append: async (entry) => {
            logged.push(entry);
            return { ok: true, value: { ...entry, id: "l", seq: logged.length } };
          },
        },
        now: () => time,
      });
    const seed = createFileNotificationStorage({ path });
    await seed.create({
      id: "apt_1:done-question",
      appointmentId: "apt_1",
      kind: "done-question",
      dueAt: "2026-11-28T10:30:00.000Z",
      text: "t",
      state: { status: "sent", sentAt: "2026-11-28T10:30:00.000Z" },
    });
    const first = await build().answer({ notificationId: "apt_1:done-question", value: "done" });
    expect(first.ok && first.value.followUp).toBe("done");

    const second = build();
    const listed = await second.list();
    expect(listed.ok && followUpState(listed.value)).toBe("done");
    const again = await second.answer({ notificationId: "apt_1:done-question", value: "not-done" });
    expect(again.ok === false && again.error.message).toBe("Notification was already answered.");
    expect(logged.length).toBe(1);
  });
});
