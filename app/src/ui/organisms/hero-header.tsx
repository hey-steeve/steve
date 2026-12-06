import type { ComponentProps, ReactNode } from "react";
import { Avatar, BigNumber, Heading, Text } from "../atoms";

type HeroHeaderProps = {
  title: string;
  headingLevel?: ComponentProps<typeof Heading>["level"];
  date?: string;
  bigNumber?: { value?: string; caption: string };
  action?: ReactNode;
  mascot?: ReactNode;
  trailing?: ReactNode;
  avatarLink?: { href: string; label: string; src: string };
  children?: ReactNode;
};

export function HeroHeader({
  title, headingLevel = 1, date, bigNumber, action, mascot, trailing, avatarLink, children,
}: HeroHeaderProps) {
  const heading = title.trim();
  const formattedDate = date?.trim();
  const avatar = avatarLink && (
    <a className="ui-hero-header__trailing ui-hero-header__avatar-link" href={avatarLink.href} aria-label={avatarLink.label}>
      <Avatar src={avatarLink.src} alt="" />
    </a>
  );

  return (
    <header className="ui-hero-header">
      {(heading || formattedDate || trailing || avatar) && (
        <div className="ui-hero-header__top">
          {(heading || formattedDate) && <div className="ui-hero-header__intro">
            {heading && <Heading level={headingLevel}>{heading}</Heading>}
            {formattedDate && <Text variant="caption">{formattedDate}</Text>}
          </div>}
          {avatar ?? (trailing && <div className="ui-hero-header__trailing">{trailing}</div>)}
        </div>
      )}
      {(bigNumber || action || mascot) && (
        <div className="ui-hero-header__body">
          {(bigNumber || action) && <div className="ui-hero-header__summary">
            {bigNumber && (bigNumber.value === undefined ? <Text variant="caption">{bigNumber.caption}</Text>
              : <BigNumber value={bigNumber.value} caption={bigNumber.caption.trim()} />)}
            {action}
          </div>}
          {mascot && <div className="ui-hero-header__mascot" aria-hidden="true">{mascot}</div>}
        </div>
      )}
      {children}
    </header>
  );
}
