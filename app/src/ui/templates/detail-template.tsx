import type { ComponentProps, ReactNode } from "react";
import type { Heading } from "../atoms";
import { Sheet } from "../organisms";
import { TemplateHeader } from "./template-header";

type DetailTemplateProps = {
  title: string;
  headingLevel?: ComponentProps<typeof Heading>["level"];
  backHref: string;
  backLabel: string;
  onBack?: (() => void) | undefined;
  trailing?: ReactNode;
  sheetLabel?: string | undefined;
  children: ReactNode;
};

export function DetailTemplate({ title, headingLevel, backHref, backLabel, onBack, trailing, sheetLabel = "", children }: DetailTemplateProps) {
  return (
    <div className="ui-detail-template">
      <TemplateHeader title={title} headingLevel={headingLevel} backHref={backHref} backLabel={backLabel} onBack={onBack} trailing={trailing} />
      <Sheet label={sheetLabel}>{children}</Sheet>
    </div>
  );
}
