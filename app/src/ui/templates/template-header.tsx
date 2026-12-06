import type { ComponentProps, ReactNode } from "react";
import { Heading, Icon } from "../atoms";

type TemplateHeaderProps = {
  title: string;
  headingLevel?: ComponentProps<typeof Heading>["level"] | undefined;
  backHref?: string | undefined;
  backLabel?: string | undefined;
  onBack?: (() => void) | undefined;
  trailing?: ReactNode;
};

export function TemplateHeader({ title, headingLevel = 1, backHref, backLabel, onBack, trailing }: TemplateHeaderProps) {
  const heading = title.trim();
  const href = backHref?.trim();
  const label = backLabel?.trim();

  return (
    <header className="ui-template-header">
      {href && label && (
        <a
          className="ui-template-header__back"
          href={href}
          aria-label={label}
          onClick={onBack === undefined ? undefined : (event) => {
            event.preventDefault();
            onBack();
          }}
        >
          <Icon name="chevron-left" />
        </a>
      )}
      {heading && <Heading level={headingLevel}>{heading}</Heading>}
      {trailing != null && typeof trailing !== "boolean" && <div className="ui-template-header__trailing">{trailing}</div>}
    </header>
  );
}
