import type { BrowserContextOptions } from "playwright";

export const host = "127.0.0.1";
export const fixedInstant = "2026-11-30T08:00:00.000Z";
export const mobileContext = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
  colorScheme: "light",
  reducedMotion: "reduce",
  serviceWorkers: "block",
} satisfies BrowserContextOptions;

export const variants = [
  { name: "normal", seedStorage: true, apiStatus: 200 },
  { name: "empty", seedStorage: false, apiStatus: 200 },
  { name: "error", seedStorage: true, apiStatus: 503 },
] as const;

type Variant = (typeof variants)[number];
type Scenario = "chat-error" | "empty-week";

type Screen = {
  readonly name: string;
  readonly route: `/${string}`;
  readonly heading: string | RegExp;
  readonly storage: Readonly<Record<string, string>>;
  readonly scenarios: Partial<Record<Variant["name"], Scenario>>;
};

export const screens: readonly Screen[] = [
  {
    name: "home",
    route: "/chat",
    heading: /^Hello/,
    storage: {
      "steve.plan.v1": "alan",
      "steve.community.v1": JSON.stringify({ berries: 120, invited: 0, joined: [] }),
    },
    scenarios: { error: "chat-error" },
  },
  {
    name: "agenda",
    route: "/agenda",
    heading: "My calendar",
    storage: { "steve.plan.v1": "alan" },
    scenarios: { empty: "empty-week" },
  },
];

export function fixtureFor(screen: Screen, variant: Variant) {
  return {
    storage: variant.seedStorage ? screen.storage : {},
    apiStatus: variant.apiStatus,
    scenario: screen.scenarios[variant.name],
  };
}

export const mockError = "The screenshot fixture could not send your message.";

export function mockApi(pathname: string, status: number) {
  if (status >= 400) return { status, json: { error: mockError } };
  const json = pathname === "/api/chat"
    ? { reply: "Hello from the screenshot fixture.", mocked: true, model: "mock" }
    : {};
  return { status, json };
}

export function screenshotName(screen: string, variant: Variant["name"]): string {
  return `${screen}-${variant}.png`;
}

export function resolvePort(value: string | undefined): number {
  const port = value === undefined ? 3240 : Number(value);
  if ((value !== undefined && !/^\d{1,5}$/.test(value)) || port < 1 || port > 65535 || port === 3000) {
    throw new Error("SCREENSHOT_PORT must be a port from 1 to 65535 other than 3000.");
  }
  return port;
}

export function allowUrl(url: URL, port: number): boolean {
  return url.protocol === "http:" && url.hostname === host && (url.port || "80") === String(port);
}
