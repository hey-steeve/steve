"use client";

import type { Reminder, ReminderChannel } from "@steve/reminders";
import { useEffect, useRef, useState } from "react";
import { allowPremiumAction } from "../../community/plan";
import { useLocale, useT } from "../../i18n";
import type { CatalogKey } from "../../i18n";
import { ActionPanel } from "../../ui/organisms";
import { createDemoReminderSchedule, formatWhen, reminderSlots } from "./reminder-schedule";
import type { SlotId } from "./reminder-schedule";

const slotKeys: Record<SlotId, CatalogKey> = {
  eve18: "reminders.controls.eve18",
  eve20: "reminders.controls.eve20",
  morning8: "reminders.controls.morning8",
};
const channelKeys: Record<ReminderChannel, CatalogKey> = { sms: "reminders.controls.sms", call: "reminders.controls.call" };
const channels: readonly ReminderChannel[] = ["sms", "call"];

type Props = {
  appointmentId: string;
  practitionerName: string;
  startsAt: string;
  remindAt: string;
  now: string;
};

/** In-browser demo of the reminder time and channel controls. Nothing is sent. */
export function ReminderControls({ appointmentId, practitionerName, startsAt, remindAt, now }: Props) {
  const t = useT();
  const locale = useLocale();
  const schedule = useRef<Awaited<ReturnType<typeof createDemoReminderSchedule>>["service"]>(undefined);
  const [active, setActive] = useState<Pick<Reminder, "id" | "status" | "remindAt" | "channel">>({ id: "", status: "cancelled", remindAt, channel: "sms" });
  const [editing, setEditing] = useState(false);
  const [channel, setChannel] = useState<ReminderChannel>("sms");
  const [at, setAt] = useState(remindAt);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState<string>();
  const slots = reminderSlots(startsAt, now);

  useEffect(() => {
    let mounted = true;
    void createDemoReminderSchedule({ appointmentId, practitionerName, startsAt, remindAt }, now).then(({ service, initial }) => {
      if (!mounted) return;
      schedule.current = service;
      if (initial !== undefined) setActive(initial);
    });
    return () => {
      mounted = false;
    };
  }, [appointmentId, practitionerName, startsAt, remindAt, now]);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await saveOnce();
    } finally {
      setSaving(false);
    }
  }

  async function saveOnce() {
    setError(undefined);
    setStatus(undefined);
    if (channel === "call" && !allowPremiumAction("phone-reminders")) return setError(t("reminders.controls.premium"));
    const service = schedule.current;
    if (service === undefined) return setError(t("reminders.controls.scheduleFailed"));
    let cancelled: Reminder | undefined;
    if (active.status === "scheduled") {
      const result = await service.cancel(active.id);
      if (!result.ok) return setError(t("reminders.controls.cancelFailed"));
      cancelled = result.value.reminder;
    }
    const scheduled = await service.schedule({ appointmentId, remindAt: at, channel, details: { type: "appointment" } });
    if (!scheduled.ok) {
      if (cancelled !== undefined) setActive(cancelled);
      return setError(t("reminders.controls.scheduleFailed"));
    }
    setActive(scheduled.value);
    setEditing(false);
    setStatus(t("reminders.controls.updated"));
  }

  const current = t("reminders.controls.current").replace("{when}", () => formatWhen(active.remindAt, locale));
  return (
    <ActionPanel
      id={`controls-${appointmentId}`}
      title={t("reminders.controls.title")}
      source="scripted"
      text={`${current} · ${t(channelKeys[active.channel])}`}
      groups={editing ? [
        { id: "channel", label: t("reminders.controls.channel"), choices: channels.map((value) => ({ id: value, label: t(channelKeys[value]), pressed: channel === value, onSelect: () => setChannel(value) })) },
        { id: "time", label: t("reminders.controls.time"), choices: slots.map((slot) => ({ id: slot.id, label: t(slotKeys[slot.id]), pressed: Date.parse(at) === Date.parse(slot.remindAt), onSelect: () => setAt(slot.remindAt) })) },
      ] : []}
      actions={editing ? [
        { id: "cancel", label: t("reminders.controls.cancel"), variant: "secondary", onClick: () => { setEditing(false); setError(undefined); } },
        { id: "save", label: t("reminders.controls.save"), disabled: saving, onClick: () => void save() },
      ] : [{ id: "edit", label: t("reminders.controls.edit"), onClick: () => { setChannel(active.channel); setAt(active.remindAt); setEditing(true); setStatus(undefined); } }]}
      {...(status && { status })}
      {...(error && { error })}
    />
  );
}
