import type { ReactNode } from "react";

type Message = {
  id: string;
  role: "user" | "agent" | "error";
  text: string;
  footer?: ReactNode;
  pending?: boolean;
  /** Leads agent and error rows, trails user rows. */
  avatar?: ReactNode;
  /** Rendered above the bubble. */
  header?: ReactNode;
  /** Rich bubble content (for example markdown). Replaces `text` inside the bubble. */
  body?: ReactNode;
  /** Adds the danger accent to an agent bubble. */
  urgent?: boolean;
};

function MessageBubble({ role, text, body, pending, urgent }: Pick<Message, "role" | "text" | "body" | "pending" | "urgent">) {
  const className = [
    "ui-message-bubble", `ui-message-bubble--${role}`,
    body != null && "ui-message-bubble--rich", urgent && "ui-message-bubble--urgent",
  ].filter(Boolean).join(" ");
  const alert = role === "error" ? "alert" : undefined;
  return body == null
    ? <p className={className} role={alert} aria-busy={pending || undefined}>{text}</p>
    : <div className={className} role={alert} aria-busy={pending || undefined}>{body}</div>;
}

export function Transcript({ messages, label }: { messages: readonly Message[]; label?: string }) {
  return (
    <ol className="ui-transcript" role="list" aria-live="polite" aria-label={label?.trim() || undefined}>
      {messages.map(({ id, role, text, footer, pending, avatar, header, body, urgent }) => {
        const content = text.trim();
        const hasFooter = footer != null && typeof footer !== "boolean" && footer !== "";
        if (!content && !hasFooter) return null;

        const parts = (
          <>
            {header}
            {content && <MessageBubble role={role} text={content} body={body} pending={pending ?? false} urgent={urgent ?? false} />}
            {footer}
          </>
        );
        return (
          <li key={id} className={`ui-transcript__row ui-transcript__row--${role}${avatar == null ? "" : " ui-transcript__row--avatar"}`}
            tabIndex={role === "user" ? undefined : -1}>
            {avatar == null ? parts : (
              <>
                {role !== "user" && avatar}
                <div className="ui-transcript__body">{parts}</div>
                {role === "user" && avatar}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
