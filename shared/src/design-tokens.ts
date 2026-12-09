const indigo500 = "#5c59f3";
const lavender100 = "#eaddf2";
const page = "#eff1fe";
const profile = "#daddfe";
const emphasis = 500;
const fontFallback = ["Helvetica", "Arial", "sans-serif"] as const;

const softCompanion = {
  color: {
    indigo500,
    primary: indigo500,
    indigo700: "#2f33a8",
    indigo900: "#0c0a66",
    indigo100: "#d6dbff",
    indigo50: "#f0f3ff",
    lavender100,
    page,
    profile,
    heading: "#282830",
    foreground: "#464754",
    caption: "#656779",
    grey500: "#9da3ba",
    canvas: "#ffffff",
    surface: "#f5f8fe",
    border: "#ecf1fc",
    cream: "#fffcf5",
    creamCard: "#fff3e5",
    fluoYellow: "#fcff7e",
    teal: "#2aa79c",
    tealDeep: "#124548",
    orange: "#ff9359",
    danger: "#ed4e4e",
    success: "#7fca6c",
  },
  radius: {
    sm: "8px",
    md: "12px",
    lg: "16px",
    default: "16px",
  },
  space: {
    3: "12px",
  },
  shadow: {
    faint:
      "0 1px 2px rgba(12,10,102,0.06), 0 4px 16px rgba(12,10,102,0.06)",
    berry: "inset 0 -2px 0 rgba(0, 0, 0, 0.12)",
  },
  font: {
    family: "Alan Sans",
    fallback: fontFallback,
    weight: {
      body: 400,
      heading: 600,
      button: emphasis,
    },
  },
} as const;

const { color, radius, space, shadow, font } = softCompanion;

const heroStops = {
  radial: color.indigo100,
  linearStart: color.lavender100,
  linearEnd: color.page,
} as const;

const berryStops = {
  start: "#ff8fb0",
  end: "#d6336c",
} as const;

const frost = {
  navBlur: "18px",
  fill: {
    avatar: "rgba(255, 255, 255, 0.45)",
    weekDay: "rgba(255, 255, 255, 0.53)",
    agendaTotal: "rgba(255, 255, 255, 0.54)",
    agendaLink: "rgba(255, 255, 255, 0.62)",
    nav: "rgba(255, 255, 255, 0.8)",
  },
  border: {
    hero: "rgba(255, 255, 255, 0.9)",
    weekDay: "rgba(255, 255, 255, 0.7)",
    agendaTotal: "rgba(255, 255, 255, 0.74)",
    nav: color.border,
  },
} as const;

const panelBackgrounds = [
  "color.canvas", "color.page", "color.surface", "color.cream", "color.indigo50",
] as const;

type ColorName =
  | `color.${keyof typeof color}`
  | `frost.fill.${keyof typeof frost.fill}`
  | "hero.caption"
  | "chip.tealTint"
  | "demoTag.background"
  | "demoTag.text";
type Backgrounds = readonly ColorName[] | "hero.stops";
type ContrastPair = {
  name: string;
  text: ColorName;
  backgrounds: Backgrounds;
  over?: Backgrounds;
  large: boolean;
};

export const designTokens = {
  ...softCompanion,
  hero: {
    stops: heroStops,
    gradient: `radial-gradient(ellipse at 92% 63%, ${heroStops.radial} 0%, transparent 58%), linear-gradient(153deg, ${heroStops.linearStart} 0%, ${heroStops.linearEnd} 78%)`,
    caption: color.foreground,
    // Layer the grain above the gradient and below the hero content.
    grain: {
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(`
        <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
          <filter id="grain">
            <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" stitchTiles="stitch"/>
            <feColorMatrix type="saturate" values="0"/>
          </filter>
          <rect width="100%" height="100%" filter="url(#grain)"/>
        </svg>
      `.trim())}")`,
      opacity: 0.025,
      mixBlendMode: "multiply",
    },
  },
  berry: {
    stops: berryStops,
    gradient: `radial-gradient(circle at 35% 35%, ${berryStops.start}, ${berryStops.end})`,
  },
  radiusScale: {
    xs: radius.sm,
    sm: radius.md,
    md: radius.lg,
    card: "21px",
    cardLarge: "22px",
    sheet: "32px",
    pill: "999px",
  },
  spaceScale: {
    // Round the mockup gaps to the nearest 4px, rounding ties up.
    xs: "4px",
    sm: "8px",
    md: space[3],
    lg: "16px",
    xl: "20px",
    "2xl": "24px",
    "3xl": "32px",
    "4xl": "40px",
  },
  typeScale: {
    size: {
      caption: "12px",
      detail: "13px",
      subhead: "14px",
      body: "15px",
      cardHeading: "16px",
      heroSummary: "17px",
      dayNumber: "18px",
      sectionHeading: "23px",
      homeHeading: "32px",
      agendaHeading: "39px",
      agendaNumber: "44px",
      display: "106px",
    },
    weight: {
      display: "240",
      agendaNumber: "260",
      body: `${font.weight.body}`,
      button: `${font.weight.button}`,
      heading: `${font.weight.heading}`,
    },
    letterSpacing: {
      display: "-0.085em",
      homeHeading: "-0.045em",
      agendaHeading: "-0.055em",
      sectionHeading: "-0.028em",
      cardHeading: "-0.02em",
      appointmentHeading: "-0.019em",
    },
    lineHeight: {
      display: "0.85",
      number: "1",
      nav: "1.1",
      heading: "1.12",
      heroSummary: "1.18",
      body: "1.35",
    },
  },
  frost,
  elevation: {
    none: "none",
    faint: shadow.faint,
    raised: "0 2px 4px rgba(12,10,102,0.08), 0 8px 24px rgba(12,10,102,0.10)",
    floatingNav: "0 1px 2px rgba(12,10,102,0.06), 0 12px 40px rgba(12,10,102,0.12)",
  },
  motion: {
    duration: { fast: "120ms", base: "200ms", slow: "320ms" },
    easing: {
      standard: "cubic-bezier(0.2, 0, 0, 1)",
      emphasized: "cubic-bezier(0.16, 1, 0.3, 1)",
    },
    reducedMotion: "0.01ms",
  },
  chip: {
    // Layer 14% teal over canvas to match the mockup's color mix.
    tealTint: "rgba(42, 167, 156, 0.14)",
  },
  demoTag: { background: color.indigo50, text: color.indigo700, border: color.indigo100 },
  contrastPairs: [
    { name: "Panel headings", text: "color.heading", backgrounds: panelBackgrounds, large: false },
    { name: "Panel text", text: "color.foreground", backgrounds: panelBackgrounds, large: false },
    { name: "Panel captions", text: "color.caption", backgrounds: panelBackgrounds, large: false },
    { name: "Hero headings", text: "color.heading", backgrounds: "hero.stops", large: true },
    { name: "Hero captions", text: "hero.caption", backgrounds: "hero.stops", large: false },
    { name: "Hero display number", text: "color.indigo900", backgrounds: "hero.stops", large: true },
    { name: "Hero summary", text: "color.indigo900", backgrounds: "hero.stops", large: false },
    {
      name: "Frosted agenda link", text: "color.indigo700", backgrounds: ["frost.fill.agendaLink"],
      over: "hero.stops", large: false,
    },
    {
      name: "Frosted agenda total", text: "color.indigo900", backgrounds: ["frost.fill.agendaTotal"],
      over: "hero.stops", large: false,
    },
    {
      name: "Frosted weekday label", text: "color.caption", backgrounds: ["frost.fill.weekDay"],
      over: "hero.stops", large: false,
    },
    {
      name: "Frosted weekday number", text: "color.heading", backgrounds: ["frost.fill.weekDay"],
      over: "hero.stops", large: false,
    },
    {
      name: "Inactive tab", text: "color.caption", backgrounds: ["frost.fill.nav"],
      over: panelBackgrounds, large: false,
    },
    { name: "Active tab", text: "color.indigo700", backgrounds: ["color.indigo50"], large: false },
    { name: "Today chip", text: "color.canvas", backgrounds: ["color.indigo700"], large: false },
    { name: "Time pill", text: "color.canvas", backgrounds: ["color.indigo900"], large: false },
    {
      name: "Teal chip", text: "color.tealDeep", backgrounds: ["chip.tealTint"],
      over: ["color.canvas"], large: false,
    },
    { name: "Demo tag", text: "demoTag.text", backgrounds: ["demoTag.background"], large: false },
    { name: "Cream chip", text: "color.foreground", backgrounds: ["color.creamCard"], large: false },
    { name: "Appointment date", text: "color.indigo700", backgrounds: ["color.surface"], large: false },
    { name: "Reminder label", text: "color.indigo900", backgrounds: ["color.surface"], large: false },
  ] satisfies readonly ContrastPair[],
} as const;
