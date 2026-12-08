import type { ReactNode } from "react";
import { Text } from "../atoms";

type AlanAppLinkProps = {
  href: string;
  target: string;
  rel: string;
  logo: ReactNode;
  title: string;
  detail: string;
  cta: string;
};

export function AlanAppLink({ href, target, rel, logo, title, detail, cta }: AlanAppLinkProps) {
  return (
    <a className="ui-alan-app-link" href={href} target={target} rel={rel}>
      {logo}
      <span className="ui-alan-app-link__copy">
        <strong>{title}</strong>
        <Text variant="caption">{detail}</Text>
      </span>
      <span className="ui-alan-app-link__cta">{cta}</span>
    </a>
  );
}
