import type { ComponentProps, ReactNode } from "react";
import { BigNumber, Heading, Text } from "../atoms";

type HeroHeaderProps = {
  title: string;
  headingLevel?: ComponentProps<typeof Heading>["level"];
  date?: string;
  bigNumber?: { value: string; caption: string };
  action?: ReactNode;
  mascot?: ReactNode;
  trailing?: ReactNode;
  children?: ReactNode;
};

export function HeroHeader({ title, headingLevel = 1, date, bigNumber, action, mascot, trailing, children }: HeroHeaderProps) {
  const heading = title.trim();
  const formattedDate = date?.trim();

  return (
    <header className="ui-hero-header">
      {(heading || formattedDate || trailing) && (
        <div className="ui-hero-header__top">
          {(heading || formattedDate) && <div className="ui-hero-header__intro">
            {heading && <Heading level={headingLevel}>{heading}</Heading>}
            {formattedDate && <Text variant="caption">{formattedDate}</Text>}
          </div>}
          {trailing && <div className="ui-hero-header__trailing">{trailing}</div>}
        </div>
      )}
      {(bigNumber || action || mascot) && (
        <div className="ui-hero-header__body">
          {(bigNumber || action) && <div className="ui-hero-header__summary">
            {bigNumber && <BigNumber value={bigNumber.value} caption={bigNumber.caption.trim()} />}
            {action}
          </div>}
          {mascot && <div className="ui-hero-header__mascot" aria-hidden="true">{mascot}</div>}
        </div>
      )}
      {children}
    </header>
  );
}
