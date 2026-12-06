// Plain module: the server reads the plan from this cookie. No "use client" here.
export type Plan = "alan" | "free";

export const PLAN_COOKIE = "steve.plan";
export const DEFAULT_PLAN: Plan = "alan";
const ONE_YEAR_SECONDS = 31_536_000;

export function isPlan(value: unknown): value is Plan {
  return value === "alan" || value === "free";
}

/** Missing or invalid value gives the default plan, same as the client. */
export function parsePlan(value: string | undefined): Plan {
  return isPlan(value) ? value : DEFAULT_PLAN;
}

export function planFromCookieHeader(header: string): Plan {
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index !== -1 && part.slice(0, index).trim() === PLAN_COOKIE) return parsePlan(part.slice(index + 1).trim());
  }
  return DEFAULT_PLAN;
}

export function planCookieString(plan: Plan): string {
  return `${PLAN_COOKIE}=${plan}; path=/; SameSite=Lax; max-age=${ONE_YEAR_SECONDS}`;
}
