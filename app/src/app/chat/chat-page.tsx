"use client";

import type { EmergencyCalls } from "@steve/triage";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { composerControl, type ComposerControl } from "../../chat/composer-control";
import { demoUserAvatarSrc } from "../../chat/demo-user-avatar";
import { parseDirectoryFilters, type DirectoryFilters } from "../../chat/directory-query";
import type { ExchangeKind } from "../../chat/exchange";
import { heroSrc, replyAvatarSrc, steveFace } from "../../chat/faces";
import { homeGreeting } from "../../chat/home-greeting";
import { ChatMarkdown } from "../../chat/markdown";
import { newMessageId } from "../../chat/message-id";
import {
  answerStep,
  baseSteps,
  parseTriageOutcome,
  searchStep,
  triageTraceHeader,
  type FinishedTrace,
  type TraceStep,
} from "../../chat/thinking-trace";
import { chatRequestLimits, parseChatCalls, parseChatReply, toProviderMessages } from "../../chat/request";
import { useDictation } from "../../chat/speech";
import { useT } from "../../i18n";
import { Composer, Transcript } from "../../ui/organisms";
import { DetailTemplate } from "../../ui/templates";
import type { CallDeps, ThreadMessage } from "../../voice/live-call";
import { createBrowserCallDeps } from "../../voice/mock-call";
import { useLiveCall, type ThreadEvent } from "../../voice/use-live-call";
import { AppNav } from "../app-nav";
import { steveHrefFor, tabIdFor, type returnHrefFor } from "../tabs";
import { AgentCallBar, PhoneIcon } from "./agent-call-bar";
import { DirectoryWidget } from "./directory-widget";
import { LiveTrace, TraceSummary } from "./thinking-trace";
import { HomeTopBar } from "./home-view";
import { sleepDiscussPrompt } from "./home-community";
import { HomeBlocks } from "./home-customize";
import { runPractitionerSearch, type DirectoryResult } from "./search-practitioners";
import "./chat.css";
import "./directory-widget.css";

const disclaimer = "Steve is not a doctor and does not diagnose.";

const fallbackReply = "I couldn’t answer. Please try again.";
const clientTimeoutMs = 35_000;
const closeAnimationMs = 240;
const keyboardOpenGap = 120;
const nearBottomGap = 80;

type TranscriptMessages = ComponentProps<typeof Transcript>["messages"][number][];
type ComposerProps = ComponentProps<typeof Composer>;

type UiMessage = { readonly voice?: true } & (
  | {
      readonly id: string;
      readonly role: "user";
      readonly content: string;
      readonly transcript?: "partial" | "final";
    }
  | {
      readonly id: string;
      readonly role: "agent" | "error";
      readonly content: string;
      readonly calls?: EmergencyCalls | undefined;
      readonly forcedSentences?: readonly string[];
      readonly directory?: { readonly filters: DirectoryFilters; readonly result: DirectoryResult };
      readonly trace?: FinishedTrace;
    }
);

type ChatPageProps =
  | { readonly mode: "home"; readonly patientFirstName?: string }
  | {
      readonly mode: "conversation";
      readonly returnHref?: ReturnType<typeof returnHrefFor>;
      readonly discussSleep?: boolean;
      readonly callDeps?: CallDeps;
    };

export default function ChatPage(props: ChatPageProps) {
  const [session, setSession] = useState(0);
  return (
    <ChatScreen
      {...props}
      key={session}
      startDiscussion={session === 0 && props.mode === "conversation" && props.discussSleep === true}
      onNewConversation={() => setSession((current) => current + 1)}
    />
  );
}

function ChatScreen(props: ChatPageProps & {
  readonly startDiscussion: boolean;
  readonly onNewConversation: () => void;
}) {
  const router = useRouter();
  const t = useT();
  const home = props.mode === "home";
  const returnHref = props.mode === "conversation" ? props.returnHref ?? "/" : "/";
  const discussionPending = useRef(props.startDiscussion);
  const [messages, setMessages] = useState<readonly UiMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [exchange, setExchange] = useState<ExchangeKind>("idle");
  const [demo, setDemo] = useState(false);
  const [pendingDirectory, setPendingDirectory] = useState<DirectoryFilters>();
  const [liveTrace, setLiveTrace] = useState<{
    readonly startedAt: number;
    readonly steps: readonly TraceStep[];
  }>();
  const traceStart = useRef(0);
  const [refining, setRefining] = useState(false);
  const [ended, setEnded] = useState(false);
  const newConversationRef = useRef<HTMLButtonElement>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [callDeps] = useState(() => (props.mode === "conversation" ? props.callDeps : undefined) ?? createBrowserCallDeps());
  const callNumber = useRef(0);
  const draftRef = useRef(draft);
  const busy = useRef(false);
  const conversation = useRef(0);
  const pageRef = useRef<HTMLElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [unseenReply, setUnseenReply] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const restoreFocus = useRef(false);
  draftRef.current = draft;

  const dictation = useDictation({
    getDraft: () => draftRef.current,
    onTranscript: setDraft,
  });
  const call = useLiveCall(onThreadEvent, callDeps);
  const callOpen = call.phase === "connecting" || call.phase === "active";
  const [leaving, setLeaving] = useState(false);
  const closing = useRef(false);
  const control = composerControl({
    draft,
    listening: dictation.listening,
    supported: dictation.supported,
  });

  useEffect(() => {
    if (ended) {
      newConversationRef.current?.focus();
    }
  }, [ended]);

  useEffect(() => {
    if (!home && !props.startDiscussion) {
      fieldRef.current?.focus();
    }
  }, [home, props.startDiscussion]);

  useEffect(() => {
    if (!discussionPending.current) return;
    discussionPending.current = false;
    window.history.replaceState(null, "", steveHrefFor(tabIdFor(returnHref) ?? "home"));
    send(sleepDiscussPrompt, false);
  }, [returnHref]);

  useEffect(() => {
    if (call.phase === "ended") {
      setMessages((current) =>
        current.some(isPartialTranscript)
          ? current.filter((message) => !isPartialTranscript(message))
          : current,
      );
    }
  }, [call.phase]);

  useEffect(() => {
    if (exchange !== "rendering") {
      return;
    }
    const timer = window.setTimeout(() => {
      setExchange("settled");
    }, 700);
    return () => {
      window.clearTimeout(timer);
    };
  }, [exchange]);

  useEffect(() => {
    if (exchange !== "settled") {
      return;
    }
    const timer = window.setTimeout(() => {
      setExchange("idle");
    }, 1400);
    return () => {
      window.clearTimeout(timer);
    };
  }, [exchange]);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread === null) {
      return;
    }
    const onScroll = () => {
      pinned.current = threadNearBottom(thread);
      if (!pinned.current) {
        return;
      }
      setUnseenReply((current) => (current ? false : current));
    };
    thread.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      thread.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread === null || !pinned.current) {
      return;
    }
    if (messages.length === 0) {
      thread.scrollTop = 0;
      return;
    }
    scrollThreadToBottom(thread);
  }, [messages, showTranscript, callOpen, pendingDirectory]);

  useEffect(() => {
    const field = fieldRef.current;
    if (field === null) {
      return;
    }
    resizeComposerField(field);
  }, [draft]);

  useEffect(() => {
    if (!restoreFocus.current) {
      return;
    }
    restoreFocus.current = false;
    fieldRef.current?.focus();
  }, [messages]);

  useEffect(() => {
    if (!leaving) {
      return;
    }
    const column = columnRef.current;
    let finished = false;
    const finishExit = () => {
      if (finished) return;
      finished = true;
      router.replace(returnHref);
    };
    const timer = window.setTimeout(finishExit, closeAnimationMs);
    const finish = (event: globalThis.AnimationEvent) => {
      if (
        event.target !== column ||
        event.animationName !== "chat-column-out"
      ) {
        return;
      }
      finishExit();
    };
    column?.addEventListener("animationend", finish);
    column?.addEventListener("animationcancel", finish);
    return () => {
      window.clearTimeout(timer);
      column?.removeEventListener("animationend", finish);
      column?.removeEventListener("animationcancel", finish);
    };
  }, [leaving, returnHref, router]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const page = pageRef.current;
    if (viewport == null || page === null || !Number.isFinite(viewport.height)) {
      return;
    }
    const html = document.documentElement;
    const body = document.body;
    const previous = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
    };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";

    let frame: number | null = null;
    let keyboardOpen = false;
    const apply = () => {
      frame = null;
      const thread = threadRef.current;
      const keepBottom = threadNearBottom(thread);
      const zoomed = Math.abs(viewport.scale - 1) >= 0.01;
      const unzoomedHeight = viewport.height * viewport.scale;
      const keyboardNow = window.innerHeight - unzoomedHeight > keyboardOpenGap;
      const keyboardOpened = keyboardNow && !keyboardOpen && !zoomed;
      keyboardOpen = keyboardNow;
      page.style.transform = "";
      page.style.top = `${viewport.offsetTop}px`;
      page.style.height = `${viewport.height}px`;
      page.toggleAttribute("data-keyboard-open", keyboardNow && !zoomed);
      if (keepBottom || keyboardOpened) {
        scrollThreadToBottom(thread);
        pinned.current = true;
        setUnseenReply((current) => (current ? false : current));
      } else if (threadNearBottom(thread)) {
        pinned.current = true;
        setUnseenReply((current) => (current ? false : current));
      }
    };
    const pinWindow = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };
    const sync = () => {
      pinWindow();
      if (frame !== null) {
        return;
      }
      frame = window.requestAnimationFrame(apply);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    window.addEventListener("scroll", pinWindow);
    page.addEventListener("focusin", pinWindow);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      window.removeEventListener("scroll", pinWindow);
      page.removeEventListener("focusin", pinWindow);
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
      page.style.top = "";
      page.style.height = "";
      page.style.transform = "";
      page.removeAttribute("data-keyboard-open");
      html.style.overflow = previous.htmlOverflow;
      body.style.overflow = previous.bodyOverflow;
      html.style.overscrollBehavior = previous.htmlOverscroll;
      body.style.overscrollBehavior = previous.bodyOverscroll;
    };
  }, []);

  function send(text: string, restoreComposerFocus = true) {
    const content = text.trim();
    if (
      ended ||
      content.length === 0 ||
      busy.current ||
      closing.current ||
      exchange === "awaiting" ||
      exchange === "rendering"
    ) {
      return;
    }
    busy.current = true;
    restoreFocus.current = messages.length === 0 && restoreComposerFocus;
    pinned.current = true;
    setUnseenReply(false);
    dictation.stop();
    setRefining(false);
    const ticket = conversation.current;
    const message: UiMessage = { id: newMessageId(), role: "user", content };
    const history = [
      ...messages.filter((item) => !isPartialTranscript(item) && item.content !== ""),
      message,
    ];
    setMessages((current) => [...current, message]);
    setDraft((current) => (current.trim() === content ? "" : current));
    setExchange("awaiting");
    traceStart.current = Date.now();
    void post(history, ticket);
  }

  function closeConversation() {
    if (closing.current) {
      return;
    }
    closing.current = true;
    conversation.current += 1;
    dictation.stop();
    if (callOpen) call.end("hang-up");
    setUnseenReply(false);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      router.replace(returnHref);
      return;
    }
    setLeaving(true);
  }

  function finishConversation() {
    if (busy.current || callOpen || closing.current) return;
    dictation.stop();
    setEnded(true);
  }

  function startCall() {
    if (ended || callOpen || closing.current) return;
    dictation.stop();
    callNumber.current += 1;
    const history: ThreadMessage[] = [];
    for (const message of messages) {
      if (message.role === "error" || isPartialTranscript(message) || message.content.trim() === "") {
        continue;
      }
      history.push({
        role: message.role === "user" ? "user" : "assistant",
        content: message.content,
      });
    }
    void call.start(history);
  }

  function onThreadEvent(event: ThreadEvent) {
    const kind = event.type === "transcript" ? "transcript" : "calls";
    const id = `voice-${callNumber.current}-${kind}-${event.itemId}`;
    let message: UiMessage;
    if (event.type === "transcript") {
      message = {
        id,
        role: "user",
        content: event.text,
        transcript: event.final ? "final" : "partial",
      };
    } else if (event.type === "emergency") {
      message = {
        id,
        role: "agent",
        content: event.sentences.join(" "),
        forcedSentences: event.sentences,
        calls: event.calls,
      };
    } else {
      message = { id, role: "agent", content: "", calls: event.calls };
    }
    if (event.type !== "transcript" && !pinned.current) {
      setUnseenReply(true);
    }
    const voiceMessage: UiMessage = { ...message, voice: true };
    setMessages((current) => {
      if (event.type === "transcript" && event.text.trim() === "") {
        return current.filter((item) => item.id !== id);
      }
      return current.some((item) => item.id === id)
        ? current.map((item) => item.id === id ? voiceMessage : item)
        : [...current, voiceMessage];
    });
  }

  async function post(history: readonly UiMessage[], ticket: number) {
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: toProviderMessages(history),
        }),
        signal: AbortSignal.timeout(clientTimeoutMs),
      });
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (conversation.current !== ticket) {
        return;
      }
      const base = baseSteps(parseTriageOutcome(triageLabel(response)));
      if (!response.ok) {
        setLiveTrace(undefined);
        const calls = response.status === 502 ? parseChatCalls(payload) : undefined;
        pushReply("error", errorText(payload), calls);
        setExchange("failed");
        return;
      }
      const directory = typeof payload === "object" && payload !== null && "directory" in payload
        ? parseDirectoryFilters(payload.directory)
        : undefined;
      if (directory !== undefined) {
        await postDirectorySearch(directory, ticket, base);
        return;
      }
      const reply = parseChatReply(payload);
      setLiveTrace(undefined);
      if (reply.kind === "invalid") {
        pushReply("error", fallbackReply);
        setExchange("failed");
        return;
      }
      setDemo(reply.mocked);
      pushReply("agent", reply.reply, reply.calls);
      setExchange("rendering");
    } catch {
      if (conversation.current !== ticket) {
        return;
      }
      setLiveTrace(undefined);
      pushReply("error", fallbackReply);
      setExchange("failed");
    } finally {
      if (conversation.current === ticket) {
        busy.current = false;
      }
    }
  }

  function finishTrace(steps: readonly TraceStep[]): FinishedTrace {
    return { steps, ms: Date.now() - traceStart.current };
  }

  async function postDirectorySearch(
    filters: DirectoryFilters,
    ticket: number,
    base: readonly TraceStep[],
  ) {
    setPendingDirectory(filters);
    setLiveTrace({
      startedAt: traceStart.current,
      steps: [...base, searchStep(filters, { kind: "searching" })],
    });
    let result: DirectoryResult;
    try {
      result = await runPractitionerSearch(filters);
    } catch {
      result = { kind: "failed" };
    }
    if (conversation.current !== ticket) return;
    setPendingDirectory(undefined);
    setLiveTrace(undefined);
    const trace = finishTrace([
      ...base,
      searchStep(
        filters,
        result.kind === "found"
          ? { kind: "found", count: result.practitioners.length, demo: result.demo }
          : { kind: "failed" },
      ),
      answerStep,
    ]);
    const count = result.kind === "found" ? result.practitioners.length : 0;
    const content = result.kind === "failed"
      ? "Search is unavailable. Try again in a moment."
      : count === 0
        ? "I found no practitioner for these criteria."
        : `I found ${count} practitioner${count === 1 ? "" : "s"} for these criteria.`;
    if (!pinned.current) setUnseenReply(true);
    setMessages((current) => [...current, {
      id: newMessageId(), role: "agent", content, directory: { filters, result }, trace,
    }]);
    setExchange(result.kind === "failed" ? "failed" : "settled");
  }

  function pushReply(
    role: "agent" | "error",
    content: string,
    calls?: EmergencyCalls,
    trace?: FinishedTrace,
  ) {
    if (!pinned.current) {
      setUnseenReply(true);
    }
    setMessages((current) => [
      ...current,
      trace === undefined
        ? { id: newMessageId(), role, content, calls }
        : { id: newMessageId(), role, content, calls, trace },
    ]);
  }

  const dictate = () => {
    if (closing.current) {
      return;
    }
    if (!dictation.supported) {
      fieldRef.current?.focus();
      return;
    }
    dictation.toggle();
  };
  const composer = (
    <Composer
      variant="thread"
      fieldRef={fieldRef}
      value={draft}
      onChange={setDraft}
      onSubmit={() => {
        send(draft);
      }}
      maxLength={chatRequestLimits.maxMessageChars}
      placeholder={refining ? "Add the area or postcode" : "Ask anything"}
      label="Message for Steve"
      attach={{ label: "Add an attachment" }}
      action={composerAction(control)}
      onAction={dictate}
      actionDisabled={control.kind === "send" && exchange === "awaiting"}
    />
  );

  const disclaimerLine = <p className="chat-disclaimer">{disclaimer}</p>;

  const footnote =
    dictation.notice === null || dictation.notice.includes("HTTPS") ? null : (
      <p className="chat-notice">{dictation.notice}</p>
    );

  function showLatest() {
    const thread = threadRef.current;
    if (thread === null) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scrollThreadToBottom(thread);
    } else {
      thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
    }
    pinned.current = true;
    setUnseenReply(false);
    focusNewestReply(thread);
  }

  const visibleMessages = messages.filter((message) => {
    if (message.role !== "user" || message.transcript === undefined) return true;
    return callOpen ? showTranscript : message.transcript === "final";
  });

  const transcriptMessages: TranscriptMessages = visibleMessages.map((message) => {
    if (message.role === "user") {
      return { id: message.id, role: "user", text: message.content, avatar: <UserAvatar /> };
    }
    const actions = <EmergencyCallActions calls={message.calls} />;
    const header = message.trace === undefined ? undefined : <TraceSummary trace={message.trace} />;
    if (message.role === "error") {
      return { id: message.id, role: "error", text: message.content, avatar: <SteveAvatar />, footer: actions };
    }
    if (message.directory !== undefined) {
      const { filters, result } = message.directory;
      return {
        id: message.id, role: "agent", text: message.content, avatar: <SteveAvatar />, header,
        footer: result.kind === "found" ? (
          <DirectoryWidget
            filters={filters}
            practitioners={result.practitioners}
            demo={result.demo}
            onRefine={message === visibleMessages.at(-1) && !ended ? () => {
              setRefining(true);
              fieldRef.current?.focus();
            } : undefined}
          />
        ) : undefined,
      };
    }
    return {
      id: message.id, role: "agent", text: message.content, avatar: <SteveAvatar />, header, footer: actions,
      urgent: message.calls !== undefined && message.calls.length > 0,
      body: (
        <div className="chat-agent-text">
          {message.forcedSentences === undefined ? (
            <ChatMarkdown text={message.content} />
          ) : (
            message.forcedSentences.map((sentence) => <p key={sentence}>{sentence}</p>)
          )}
        </div>
      ),
    };
  });
  if (liveTrace !== undefined && pendingDirectory !== undefined) {
    transcriptMessages.push({
      id: "live-trace", role: "agent", text: "", avatar: <SteveAvatar />,
      footer: (
        <div role="status" aria-live="polite" aria-label="Steve is thinking">
          <LiveTrace steps={liveTrace.steps} startedAt={liveTrace.startedAt} />
        </div>
      ),
    });
  } else if (exchange === "awaiting") {
    transcriptMessages.push({
      id: "typing", role: "agent", text: "", avatar: <SteveAvatar />,
      footer: (
        <div className="chat-typing" role="status" aria-live="polite" aria-label="Steve is typing">
          <span className="chat-dot" />
          <span className="chat-dot" />
          <span className="chat-dot" />
        </div>
      ),
    });
  }

  function renderBody() {
    return (
      <>
        <AgentCallBar
          call={call}
          showTranscript={showTranscript}
          onToggleTranscript={() => setShowTranscript((current) => !current)}
          onRetry={startCall}
        />
        <div className="chat-scroll" ref={threadRef}>
          {home && (
            <div className="chat-hero">
              <div className="chat-home-hero">
                <div className="chat-home-brand">
                  <h1 className="chat-greeting">
                    {homeGreeting(props.patientFirstName)}
                  </h1>
                  <p className="chat-home-subtitle">
                    I’ll help you organise your care.
                  </p>
                </div>
                <img
                  className="chat-hero-mascot"
                  src={heroSrc}
                  alt=""
                  width={1459}
                  height={1078}
                />
              </div>
              <div className="chat-home-actions">
                <HomeBlocks onDiscuss={() => router.push(`${steveHrefFor("home")}&discuss=sleep`)} />
              </div>
            </div>
          )}
          {!home && (messages.length > 0 || callOpen) && (
            <div className="chat-transcript">
              <Transcript messages={transcriptMessages} />
            </div>
          )}
        </div>
        {home && <AppNav current="/" />}
        {unseenReply ? (
          <div className="chat-new-message-row">
            <button
              type="button"
              className="chat-new-message"
              aria-label="New message"
              onClick={showLatest}
            >
              New message<span aria-hidden="true">↓</span>
            </button>
          </div>
        ) : null}
        {!home && (
          <div className="chat-dock chat-dock-enter">
            {ended ? (
              <section className="chat-ended" aria-labelledby="chat-ended-title">
                <img
                  className="chat-ended-mascot"
                  src={steveFace.done}
                  alt=""
                  width={84}
                  height={84}
                />
                <h2 id="chat-ended-title">Conversation ended</h2>
                <button ref={newConversationRef} type="button" onClick={() => {
                  if (!closing.current) props.onNewConversation();
                }}>
                  New conversation
                </button>
              </section>
            ) : (
              <>
                {disclaimerLine}
                {composer}
              </>
            )}
            {footnote}
          </div>
        )}
      </>
    );
  }

  const demoBadge = demo ? <p className="chat-badge">{t("chat.demoReplies")}</p> : null;
  const callLabel = t("chat.callSteve");
  const finishLabel = t("chat.endConversation");

  return (
    <main
      ref={pageRef}
      className={home ? "chat-page chat-page-home" : "chat-page"}
    >
      <div
        ref={columnRef}
        className={leaving ? "chat-column chat-column-leave" : "chat-column"}
      >
        {home ? (
          <>
            <header className="chat-header chat-header-home">
              <HomeTopBar firstName={props.patientFirstName} />
              {demoBadge}
            </header>
            {renderBody()}
          </>
        ) : (
          <DetailTemplate
            title={t("app.name")}
            backHref={returnHref}
            backLabel={t("common.close")}
            onBack={closeConversation}
            trailing={callOpen || ended ? demoBadge : (
              <>
                <button
                  type="button"
                  className="chat-thread-call"
                  aria-label={callLabel}
                  title={callLabel}
                  onClick={startCall}
                >
                  <PhoneIcon />
                </button>
                <button
                  type="button"
                  className="chat-finish"
                  aria-label={finishLabel}
                  title={finishLabel}
                  disabled={exchange === "awaiting"}
                  onClick={finishConversation}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 4H5v16h6m-1-8h10m-4-4 4 4-4 4" />
                  </svg>
                </button>
                {demoBadge}
              </>
            )}
          >
            {renderBody()}
          </DetailTemplate>
        )}
      </div>
    </main>
  );
}

function EmergencyCallActions({ calls }: { readonly calls: EmergencyCalls | undefined }) {
  if (calls === undefined) {
    return null;
  }
  return (
    <div className="chat-emergency-calls">
      {calls.map(({ number }) => (
        <a key={number} href={`tel:${number}`}>
          <PhoneIcon />
          Call {number}
        </a>
      ))}
    </div>
  );
}

function isPartialTranscript(message: UiMessage): boolean {
  return message.role === "user" && message.transcript === "partial";
}

function composerAction(control: ComposerControl): ComposerProps["action"] {
  if (control.kind === "send") {
    return { kind: "send", label: "Send" };
  }
  return {
    kind: "dictate",
    listening: control.listening,
    supported: control.supported,
    label: control.listening ? "Stop dictation" : control.supported ? "Dictate a message" : "Type a message",
  };
}

function SteveAvatar() {
  return (
    <span className="chat-avatar chat-avatar-agent" aria-hidden="true">
      <img src={replyAvatarSrc} alt="" width={24} height={24} />
    </span>
  );
}

function UserAvatar() {
  return (
    <span className="chat-avatar chat-avatar-user" aria-hidden="true">
      {demoUserAvatarSrc === undefined ? (
        <svg width="18" height="18" viewBox="0 0 24 24">
          <path
            fill="currentColor"
            d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-6 1.8-6 4v1h12v-1c0-2.2-2.7-4-6-4z"
          />
        </svg>
      ) : (
        <img
          src={demoUserAvatarSrc}
          alt=""
          width={192}
          height={192}
        />
      )}
    </span>
  );
}

function focusNewestReply(thread: HTMLElement): void {
  const newest = thread.querySelector(".ui-transcript > li:last-child");
  if (!(newest instanceof HTMLElement)) {
    return;
  }
  newest.focus({ preventScroll: true });
}

function scrollThreadToBottom(thread: HTMLElement | null) {
  if (thread === null) {
    return;
  }
  thread.scrollTop = thread.scrollHeight;
}

function threadNearBottom(thread: HTMLElement | null): boolean {
  if (thread === null) {
    return false;
  }
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight <= nearBottomGap;
}

function resizeComposerField(field: HTMLTextAreaElement): void {
  field.style.height = "auto";
  const style = getComputedStyle(field);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
    return;
  }
  const padding =
    Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
  const border =
    Number.parseFloat(style.borderTopWidth) +
    Number.parseFloat(style.borderBottomWidth);
  const limit = lineHeight * 5 + padding + border;
  const needed = field.scrollHeight;
  field.style.height = `${Math.min(needed, limit)}px`;
  field.style.overflowY = needed > limit ? "auto" : "hidden";
}

function errorText(body: unknown): string {
  if (typeof body !== "object" || body === null || !("error" in body)) {
    return fallbackReply;
  }
  const error: unknown = Reflect.get(body, "error");
  if (typeof error !== "string" || error.length === 0) {
    return fallbackReply;
  }
  return error;
}

function triageLabel(response: Response): string | null {
  return response.headers instanceof Headers ? response.headers.get(triageTraceHeader) : null;
}
