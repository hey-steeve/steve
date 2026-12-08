import type { ReactNode } from "react";
import { CardSurface, Heading, Text } from "../atoms";

type ProfileMembershipProps = {
  member: boolean;
  title: string;
  detail: string;
  logo: ReactNode;
  features: readonly { id: string; title: string; detail: string }[];
};

export function ProfileMembership({ member, title, detail, logo, features }: ProfileMembershipProps) {
  return (
    <section className="ui-profile-membership" data-member={member ? "" : undefined} aria-label={title}>
      <CardSurface>
        <header className="ui-profile-membership__header">
          {logo}
          <div>
            <Heading level={2}>{title}</Heading>
            <Text variant="caption">{detail}</Text>
          </div>
        </header>
        <ul className="ui-profile-membership__features">
          {features.map((feature) => (
            <li key={feature.id} data-locked={member ? undefined : ""}>
              <span className="ui-profile-membership__mark" aria-hidden="true">
                {member ? "✓" : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                    <rect x="5" y="11" width="14" height="10" rx="2.5" />
                    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                  </svg>
                )}
              </span>
              <span>
                <strong>{feature.title}</strong>
                <Text variant="caption">{feature.detail}</Text>
              </span>
            </li>
          ))}
        </ul>
      </CardSurface>
    </section>
  );
}
