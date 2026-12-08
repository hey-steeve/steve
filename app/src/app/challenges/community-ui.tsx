import type { ReactNode } from "react";
import type { Partner } from "../../community/demo";
import "./community-ui.css";

export function Berry() {
  return <span className="community-berry" aria-hidden="true" />;
}

export function Avatars(props: { readonly names: readonly string[] }) {
  return (
    <span className="community-avatars" aria-label={props.names.join(", ")}>
      {props.names.map((name, index) => (
        <span key={name} className={`community-avatar community-tone-${index % 3}`} aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
      ))}
    </span>
  );
}

export function PartnerLogo(props: { readonly partner: Partner }) {
  return (
    <span className={`community-partner community-partner-${props.partner.tone}`} aria-hidden="true">
      {props.partner.initials}
    </span>
  );
}

export function Eyebrow(props: { readonly tone?: "indigo" | "orange" | "teal"; readonly children: ReactNode }) {
  return <span className={`community-eyebrow community-eyebrow-${props.tone ?? "indigo"}`}>{props.children}</span>;
}

export function TeamIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" />
    </svg>
  );
}
