"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useT } from "../../i18n";
import { WeekStrip } from "../../ui/organisms";
import type { AgendaWeekDay } from "./agenda-view";

type AgendaInteraction = {
  selectedDay: string;
  selectDay: (day: string) => void;
  clearExport: () => void;
  exportIcs: (id: string) => Promise<void>;
  exportFailed: boolean;
};

const AgendaContext = createContext<AgendaInteraction | null>(null);

function useAgendaWeek() {
  const agenda = useContext(AgendaContext);
  if (!agenda) throw new Error("Missing AgendaWeek");
  return agenda;
}

function downloadIcs(id: string, content: string): void {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${id}.ics`;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

export function AgendaWeek({ initialDay, children }: { initialDay: string; children: ReactNode }) {
  const [selectedDay, setSelectedDay] = useState(initialDay);
  const [exportFailed, setExportFailed] = useState(false);
  const exportRequest = useRef(0);

  useEffect(() => () => {
    exportRequest.current += 1;
  }, []);

  function clearExport() {
    exportRequest.current += 1;
    setExportFailed(false);
  }

  function selectDay(day: string) {
    clearExport();
    setSelectedDay(day);
  }

  async function exportIcs(id: string) {
    const request = ++exportRequest.current;
    setExportFailed(false);
    try {
      const response = await fetch(`/api/agenda/${encodeURIComponent(id)}/ics`);
      if (response.status !== 200) throw new Error("ICS export failed");
      const content = await response.text();
      if (request === exportRequest.current) downloadIcs(id, content);
    } catch {
      if (request === exportRequest.current) setExportFailed(true);
    }
  }

  return (
    <AgendaContext value={{ selectedDay, selectDay, clearExport, exportIcs, exportFailed }}>
      {children}
    </AgendaContext>
  );
}

export function AgendaWeekStrip({ days, previousWeek, nextWeek }: {
  days: readonly AgendaWeekDay[];
  previousWeek: string;
  nextWeek: string;
}) {
  const t = useT();
  const { selectedDay, selectDay, clearExport } = useAgendaWeek();

  function onWeekClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
      clearExport();
    }
  }

  function onSelect(id: string) {
    selectDay(id);
    const appointmentId = days.find((day) => day.id === id)?.firstAppointmentId;
    if (appointmentId) {
      document.querySelector(`article[data-item-id="${CSS.escape(appointmentId)}"]`)?.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <div className="ui-week-picker">
      <WeekStrip days={days} selectedId={selectedDay} onSelect={onSelect} label={t("agenda.week.label")} />
      <div className="ui-week-picker__navigation">
        <Link className="ui-text ui-text--caption" href={`/agenda?week=${previousWeek}`} prefetch={false} onClick={onWeekClick}>{t("agenda.week.previous")}</Link>
        <Link className="ui-text ui-text--caption" href={`/agenda?week=${nextWeek}`} prefetch={false} onClick={onWeekClick}>{t("agenda.week.next")}</Link>
      </div>
    </div>
  );
}

export function AgendaExports({ appointments }: { appointments: readonly { id: string; title: string }[] }) {
  const t = useT();
  const { exportIcs, exportFailed } = useAgendaWeek();
  if (appointments.length === 0) return null;

  const action = t("agenda.ics.action");
  return (
    <>
      <details className="ui-download-list">
        <summary className="ui-text ui-text--caption">{action}</summary>
        <div>
          {appointments.map(({ id, title }) => (
            <button key={id} type="button" className="ui-button ui-button--secondary"
              onClick={() => void exportIcs(id)} aria-label={`${action} · ${title}`}>
              {title}
            </button>
          ))}
        </div>
      </details>
      {exportFailed && <p role="alert">{t("agenda.ics.error")}</p>}
    </>
  );
}
