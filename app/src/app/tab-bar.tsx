"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { headerAvatarSrc } from "../chat/faces";
import { useT } from "../i18n";
import { appTabs, steveHrefFor, tabIdFor, tabIndexFor } from "./tabs";
import "./tab-bar.css";

export { appTabs, tabIndexFor };

// Module state survives client-side navigation, so a freshly mounted bar can
// start its indicator on the tab the user just left and slide to the new one.
let lastTab: number | null = null;

export type SteveActions = {
  readonly onWrite: () => void;
};

export function AppTabBar(props: {
  readonly current: string;
  readonly floating?: boolean;
  readonly steve?: SteveActions;
}) {
  const t = useT();
  const target = tabIndexFor(props.current);
  const [shown, setShown] = useState<number | null>(() => lastTab ?? target);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setShown(target);
    });
    lastTab = target;
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [target]);

  const indicator = shown ?? target ?? 0;
  return (
    <div className={props.floating === true ? "app-tabbar app-tabbar-floating" : "app-tabbar"}>
      <nav className="app-tabs" aria-label="Steve spaces">
        <span
          className="app-tab-indicator"
          data-hidden={shown === null ? "" : undefined}
          style={{ transform: `translateX(calc(${indicator} * var(--app-tab-step)))` }}
          aria-hidden="true"
        />
        {appTabs.map((tab, index) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-label={t(`nav.${tab.id}`)}
            aria-current={index === target ? "page" : undefined}
            data-lit={index === shown ? "" : undefined}
            className="app-tab"
          >
            {tabIcons[tab.id]}
          </Link>
        ))}
      </nav>
      {props.steve === undefined ? (
        <Link className="app-tab-fab" href={steveHrefFor(tabIdFor(props.current) ?? "home")} aria-label="Talk to Steve" title="Talk to Steve">
          <SteveFace />
          <span className="app-tab-fab-badge" aria-hidden="true">
            <ChatIcon size={13} />
          </span>
        </Link>
      ) : (
        <SteveLauncher {...props.steve} />
      )}
    </div>
  );
}

function Svg({ children }: { readonly children: ReactNode }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const tabIcons = {
  home: <Svg>
    <path d="M4 10.5 12 4l8 6.5V19a2 2 0 0 1-2 2h-3v-6H9v6H6a2 2 0 0 1-2-2z" />
  </Svg>,
  challenges: <Svg>
    <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" />
    <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
  </Svg>,
  agenda: <Svg>
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </Svg>,
  documents: <Svg>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18" />
  </Svg>,
};

function SteveFace() {
  return <img className="app-tab-fab-face" src={headerAvatarSrc} alt="" width={56} height={56} />;
}

// Legacy callers can supply their own action for the Steve button.
function SteveLauncher(props: SteveActions) {
  return (
    <button
      type="button"
      className="app-tab-fab app-tab-steve"
      aria-label="Talk to Steve"
      title="Talk to Steve"
      onClick={props.onWrite}
    >
      <SteveFace />
      <span className="app-tab-fab-badge" aria-hidden="true">
        <ChatIcon size={13} />
      </span>
    </button>
  );
}

function ChatIcon({ size = 26 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    </svg>
  );
}
