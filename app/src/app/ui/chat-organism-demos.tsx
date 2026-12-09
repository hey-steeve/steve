"use client";

import { useState } from "react";
import { slotLabel } from "../../chat/demo-search";
import { steveFace } from "../../chat/faces";
import { elapsedLabel, traceSummary } from "../../chat/thinking-trace";
import { useLocale, useT } from "../../i18n";
import { Avatar, CardSurface, Heading, Text } from "../../ui/atoms";
import { CallBar, CallPanel, Composer, DirectoryResults, ProposedSlot, ThinkingTrace, Transcript } from "../../ui/organisms";

function demoAction() {}

export function ChatOrganismDemos() {
  const locale = useLocale();
  const t = useT();
  const [homeDraft, setHomeDraft] = useState("");
  const [threadDraft, setThreadDraft] = useState<string>();
  const [listening, setListening] = useState(true);
  const [startedAt] = useState(Date.now);
  const read = { id: "read", title: t("chat.trace.read"), status: "done" } as const;
  const answer = { id: "answer", title: t("chat.trace.answer"), status: "doing" } as const;
  const progress = t("chat.trace.progress");
  const messages = [
    { id: "question", role: "user", text: t("gallery.chat.user") },
    { id: "reply", role: "agent", text: t("gallery.chat.agent"), footer: <Text variant="caption">{t("gallery.chat.footer")}</Text> },
    { id: "error", role: "error", text: t("gallery.chat.error") },
    { id: "partial", role: "agent", text: t("gallery.chat.pending"), pending: true },
  ] as const;
  const label = t("gallery.chat.message");
  const thread = {
    label, placeholder: label, variant: "thread", value: threadDraft ?? t("gallery.chat.draft"), onChange: setThreadDraft,
    onSubmit: () => setThreadDraft(""), attach: { label: t("gallery.chat.attach") },
    action: { kind: "send", label: t("gallery.chat.send") },
  } as const;
  const labels = { mute: t("gallery.chat.mute"), transcript: t("gallery.chat.showTranscript"), end: t("gallery.chat.end") };
  const bar = {
    groupLabel: t("gallery.chat.controls"), title: t("app.name"),
    avatar: <Avatar src="/demo/steve-call-avatar.webp" alt="" />,
    live: true, muted: false, transcriptShown: false, labels, titles: labels,
    onToggleMute: demoAction, onToggleTranscript: demoAction, onEnd: demoAction,
  };
  const listeningBar = { ...bar, activity: "listening", subtitle: t("gallery.chat.listening") } as const;
  const practitionerName = "Camille Lunéval";
  const bookingLink = <a className="ui-button ui-button--secondary" href="/booking?practitioner=demo">{t("booking.title")}</a>;

  return (
    <>
      <CardSurface>
        <section className="ui-gallery-stack" data-ui-preview="organisms/Transcript">
          <Heading level={2}>{t("gallery.chat.transcript")}</Heading>
          <Transcript label={t("gallery.chat.transcript")} messages={messages} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/Composer">
          <Heading level={2}>{t("gallery.chat.composer")}</Heading>
          <Composer label={label} placeholder={label} variant="home" value={homeDraft} onChange={setHomeDraft} onSubmit={() => setHomeDraft("")}
            action={{ kind: "dictate", supported: true, listening, label: t(listening ? "gallery.chat.stopDictation" : "gallery.chat.dictate") }}
            onAction={() => setListening(!listening)} />
          <Composer {...thread} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/CallBar">
          <Heading level={2}>{t("gallery.chat.controls")}</Heading>
          <CallBar {...listeningBar} />
          <CallBar {...bar} muted activity="speaking" subtitle={t("gallery.chat.speaking")}
            titles={{ ...labels, mute: t("gallery.chat.unmute") }} />
          <CallBar {...bar} live={false} title={t("gallery.chat.connecting")} />
          <CallBar {...listeningBar} transcriptShown titles={{ ...labels, transcript: t("gallery.chat.hideTranscript") }} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/CallPanel">
          <CallPanel image={<img src="/mascot/state-listening.webp" alt="" width={64} height={64} />}
            status={t("gallery.chat.error")} actionLabel={t("common.retry")} onAction={() => undefined} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/ThinkingTrace">
          <ThinkingTrace kind="live" label={t("chat.trace.thinking")} statusLabel={t("chat.trace.status")}
            faceSrc={steveFace.thinking} startedAt={startedAt} elapsedLabel={(ms) => elapsedLabel(ms, t)}
            steps={[read, answer]} inProgressLabel={progress} />
          <ThinkingTrace kind="summary" steps={[read]}
            label={traceSummary({ steps: [read], ms: 1000 }, t)} inProgressLabel={progress} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/DirectoryResults">
          <DirectoryResults label={t("chat.directory.results")} specialty={t("gallery.shell.specialty")}
            place={`75011 · ${t("booking.sector.secteur-1")}`} refineLabel={t("chat.directory.refine")} onRefine={demoAction}
            source={t("chat.directory.source")}
            items={[{ id: "demo", name: practitionerName, description: t("booking.sector.secteur-1"), address: "75011 Paris", phone: "00 00 00 00 01", bookingLink }]} />
        </section>
        <section className="ui-gallery-stack" data-ui-preview="organisms/ProposedSlot">
          <ProposedSlot label={t("chat.slot.title")}
            when={slotLabel({ startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" }, locale)}
            who={t("chat.slot.with").replace("{name}", practitionerName)} action={bookingLink} />
        </section>
      </CardSurface>
      <section id="chat" className="ui-gallery-shell ui-gallery-chat" aria-label={t("gallery.chat.composition")}>
        <CallBar {...listeningBar} />
        <Transcript label={t("gallery.chat.transcript")} messages={messages} />
        <Composer {...thread} />
      </section>
    </>
  );
}
