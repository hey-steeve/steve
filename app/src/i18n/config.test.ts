import { describe, expect, it } from "vitest";
import { defaultLocale, isLocale, localeCookie, locales, LOCALE_COOKIE, resolveLocale } from "./config";

describe("locale config", () => {
  it("defaults to French", () => {
    expect(defaultLocale).toBe("fr");
  });

  it.each([
    [undefined, "fr"],
    ["", "fr"],
    ["fr", "fr"],
    ["en", "en"],
    ["EN", "fr"],
    ["Fr", "fr"],
    ["pt", "fr"],
    ["fr-FR", "fr"],
    [" en", "fr"],
    ["en;", "fr"],
    ["<script>", "fr"],
  ] as const)("resolves cookie value %j to %s", (value, expected) => {
    expect(isLocale(value)).toBe(value === "fr" || value === "en");
    expect(resolveLocale(value)).toBe(expected);
  });

  it.each(locales)("persists %s across a cookie round trip", (locale) => {
    const cookie = localeCookie(locale);
    expect(cookie).toBe(`steve-locale=${locale}; Path=/; Max-Age=31536000; SameSite=Lax`);

    const [pair = ""] = cookie.split(";");
    const [name, value] = pair.split("=");
    expect(name).toBe(LOCALE_COOKIE);
    expect(resolveLocale(value)).toBe(locale);
  });

  it("rejects an invalid locale before writing a cookie", () => {
    // @ts-expect-error Exercise validation of an untyped input.
    expect(() => localeCookie("en; Path=/profile")).toThrow(TypeError);
  });
});
