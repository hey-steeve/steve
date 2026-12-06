import type { ReactNode } from "react";

type Message = {
  id: string;
  role: "user" | "agent" | "error";
  text: string;
  footer?: ReactNode;
  pending?: boolean;
};

function MessageBubble({ role, text, pending }: Omit<Message, "id" | "footer">) {
  return <p className={`ui-message-bubble ui-message-bubble--${role}`} aria-busy={pending || undefined}>{text}</p>;
}

export function Transcript({ messages, label }: { messages: readonly Message[]; label?: string }) {
  return (
    <ol className="ui-transcript" role="list" aria-live="polite" aria-label={label?.trim() || undefined}>
      {messages.map(({ id, role, text, footer, pending }) => {
        const content = text.trim();
        const hasFooter = footer != null && typeof footer !== "boolean" && footer !== "";
        if (!content && !hasFooter) return null;

        return (
          <li key={id} className={`ui-transcript__row ui-transcript__row--${role}`}
            tabIndex={role === "user" ? undefined : -1}>
            {content && <MessageBubble role={role} text={content} pending={pending ?? false} />}
            {footer}
          </li>
        );
      })}
    </ol>
  );
}
