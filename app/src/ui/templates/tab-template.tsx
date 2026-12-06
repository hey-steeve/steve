import type { ComponentProps, ReactNode } from "react";
import { HeroHeader, Sheet } from "../organisms";

type TabTemplateProps = {
  hero?: ComponentProps<typeof HeroHeader>;
  sheetLabel?: string | undefined;
  nav: ReactNode;
  children: ReactNode;
};

export function TabTemplate({ hero, sheetLabel = "", nav, children }: TabTemplateProps) {
  // The page supplies the main landmark, and the nav slot follows the sheet.
  return (
    <div className="ui-tab-template">
      {hero && <HeroHeader {...hero} />}
      <Sheet label={sheetLabel}>{children}</Sheet>
      {nav != null && typeof nav !== "boolean" && <div className="ui-tab-template__nav">{nav}</div>}
    </div>
  );
}
