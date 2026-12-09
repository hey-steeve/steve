import { describe, expect, it } from "vitest";
import { designTokens } from "./design-tokens.ts";

const { color, hero, berry, frost, chip, demoTag, typeScale } = designTokens;

describe("Soft Companion tokens", () => {
  it("preserves every existing group and value", () => {
    const { color, radius, space, shadow, font } = designTokens;
    expect({ color, radius, space, shadow, font }).toEqual({
      color: {
        indigo500: "#5c59f3",
        primary: "#5c59f3",
        indigo700: "#2f33a8",
        indigo900: "#0c0a66",
        indigo100: "#d6dbff",
        indigo50: "#f0f3ff",
        lavender100: "#eaddf2",
        page: "#eff1fe",
        profile: "#daddfe",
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
      radius: { sm: "8px", md: "12px", lg: "16px", default: "16px" },
      space: { 3: "12px" },
      shadow: {
        faint: "0 1px 2px rgba(12,10,102,0.06), 0 4px 16px rgba(12,10,102,0.06)",
        berry: "inset 0 -2px 0 rgba(0, 0, 0, 0.12)",
      },
      font: {
        family: "Alan Sans",
        fallback: ["Helvetica", "Arial", "sans-serif"],
        weight: { body: 400, heading: 600, button: 500 },
      },
    });
  });

  it("keeps exactly the four control radii", () => {
    expect(Object.keys(designTokens.radius).sort()).toEqual(["default", "lg", "md", "sm"]);
  });
});

describe("Brume lavande scales", () => {
  it.each([
    ["radius", designTokens.radiusScale],
    ["spacing", designTokens.spaceScale],
    ["type size", typeScale.size],
  ])("uses strictly ascending pixel values for %s", (_name, scale) => {
    let previous = 0;
    for (const [name, value] of Object.entries(scale)) {
      expect(value, name).toMatch(/^[1-9]\d*px$/);
      const pixels = Number.parseInt(value, 10);
      expect(pixels, name).toBeGreaterThan(previous);
      previous = pixels;
    }
  });

  it("uses a 4px spacing grid", () => {
    for (const [name, value] of Object.entries(designTokens.spaceScale)) {
      expect(Number.parseInt(value, 10) % 4, name).toBe(0);
    }
  });

  it("uses em tracking, unitless weights and unitless line heights", () => {
    for (const [name, tracking] of Object.entries(typeScale.letterSpacing)) {
      expect(tracking, name).toMatch(/^-?\d+(?:\.\d+)?em$/);
    }
    for (const [name, weight] of Object.entries(typeScale.weight)) {
      expect(weight, name).toMatch(/^[1-9]\d{0,2}$|^1000$/);
    }
    for (const [name, height] of Object.entries(typeScale.lineHeight)) {
      expect(height, name).toMatch(/^\d+(?:\.\d+)?$/);
      expect(Number(height), name).toBeGreaterThan(0);
    }
  });
});

describe("Brume lavande mockup", () => {
  it("matches the hero stops, sheet radius and nav blur", () => {
    expect(hero.stops).toEqual({
      radial: "#d6dbff",
      linearStart: "#eaddf2",
      linearEnd: "#eff1fe",
    });
    expect(hero.gradient.replace(/\s+/g, " ")).toBe(
      "radial-gradient(ellipse at 92% 63%, #d6dbff 0%, transparent 58%), " +
        "linear-gradient(153deg, #eaddf2 0%, #eff1fe 78%)",
    );
    expect(designTokens.radiusScale.sheet).toBe("32px");
    expect(frost.navBlur).toBe("18px");
  });

  it("uses a translucent multiply layer with inline SVG grain", () => {
    expect(hero.grain.backgroundImage).toMatch(/^url\("data:image\/svg\+xml,.*"\)$/);
    expect(decodeURIComponent(hero.grain.backgroundImage)).toContain("<feTurbulence ");
    expect(hero.grain.mixBlendMode).toBe("multiply");
    expect(hero.grain.opacity).toBeGreaterThan(0);
    expect(hero.grain.opacity).toBeLessThan(1);
  });

  it("preserves the community berry gradient", () => {
    expect(berry.gradient).toBe("radial-gradient(circle at 35% 35%, #ff8fb0, #d6336c)");
  });
});

type Rgb = readonly [number, number, number];
type Rgba = { rgb: Rgb; alpha: number };
type NamedColor = { name: string; value: Rgba };

const tokenColors: Readonly<Record<string, string>> = {
  ...prefixedColors("color", color),
  ...prefixedColors("hero.stops", hero.stops),
  "hero.caption": hero.caption,
  ...prefixedColors("berry.stops", berry.stops),
  ...prefixedColors("frost.fill", frost.fill),
  ...prefixedColors("frost.border", frost.border),
  ...prefixedColors("chip", chip),
  ...prefixedColors("demoTag", demoTag),
};

describe("Brume lavande contrast", () => {
  it("defines valid colors throughout the palettes", () => {
    for (const [name, value] of Object.entries(tokenColors)) {
      expect(() => parseColor(value), name).not.toThrow();
    }
  });

  it.each(designTokens.contrastPairs)("$name meets WCAG AA", (pair) => {
    const text = resolveColor(pair.text);
    const minimum = pair.large ? 3 : 4.5;
    const bases = "over" in pair ? resolveBackgrounds(pair.over) : [];

    for (const background of resolveBackgrounds(pair.backgrounds)) {
      if (bases.length === 0) {
        expect(background.value.alpha, background.name).toBe(1);
        expectContrast(text, background.value.rgb, minimum, `${pair.text} on ${background.name}`);
        continue;
      }

      for (const base of bases) {
        expect(base.value.alpha, base.name).toBe(1);
        const effectiveBackground = composite(background.value, base.value.rgb);
        expectContrast(text, effectiveBackground, minimum, `${pair.text} on ${background.name} over ${base.name}`);
      }
    }
  });
});

function prefixedColors(prefix: string, colors: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(colors).map(([name, value]) => [`${prefix}.${name}`, value]),
  );
}

function resolveColor(name: string): Rgba {
  const value = tokenColors[name];
  if (!Object.hasOwn(tokenColors, name) || value === undefined) {
    throw new Error(`Unknown color token ${name}`);
  }
  return parseColor(value);
}

function resolveBackgrounds(names: readonly string[] | "hero.stops"): NamedColor[] {
  if (names !== "hero.stops") {
    return names.map((name) => ({ name, value: resolveColor(name) }));
  }

  // The transparent radial stop reveals the linear gradient, whose stops are tested here.
  // At the grain layer's opacity, solid black bounds the darkening from multiply.
  const darkestGrain: Rgba = { rgb: [0, 0, 0], alpha: hero.grain.opacity };
  return Object.keys(hero.stops).flatMap((stop) => {
    const name = `hero.stops.${stop}`;
    const value = resolveColor(name);
    expect(value.alpha, name).toBe(1);
    return [
      { name, value },
      { name: `${name} with darkest grain`, value: { rgb: composite(darkestGrain, value.rgb), alpha: 1 } },
    ];
  });
}

function parseColor(value: string): Rgba {
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return {
      rgb: [
        Number.parseInt(value.slice(1, 3), 16),
        Number.parseInt(value.slice(3, 5), 16),
        Number.parseInt(value.slice(5, 7), 16),
      ],
      alpha: 1,
    };
  }
  const rgba = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/.exec(value);
  if (rgba === null) {
    throw new Error(`Invalid color ${value}`);
  }
  const rgb: Rgb = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
  if (rgb.some((channel) => channel > 255)) {
    throw new Error(`Invalid color ${value}`);
  }
  return { rgb, alpha: Number(rgba[4]) };
}

function composite({ rgb: [red, green, blue], alpha }: Rgba, base: Rgb): Rgb {
  const remaining = 1 - alpha;
  return [
    red * alpha + base[0] * remaining,
    green * alpha + base[1] * remaining,
    blue * alpha + base[2] * remaining,
  ];
}

function linearize(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: Rgb): number {
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

function expectContrast(text: Rgba, background: Rgb, minimum: number, context: string): void {
  const textLuminance = luminance(composite(text, background));
  const backgroundLuminance = luminance(background);
  const lighter = Math.max(textLuminance, backgroundLuminance);
  const darker = Math.min(textLuminance, backgroundLuminance);
  expect((lighter + 0.05) / (darker + 0.05), context).toBeGreaterThanOrEqual(minimum);
}
