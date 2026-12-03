export const MAX_DETAIL_LENGTH = 200;

const REDACTED = "[redacted]";
const patterns: readonly RegExp[] = [
  /xai-[A-Za-z0-9_-]{8,}/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\d(?:[ .-]?\d){8,}/g,
];

export function sanitizeDetail(detail: string): string {
  const redacted = patterns.reduce(
    (text, pattern) => text.replace(pattern, REDACTED),
    detail,
  );
  const clean = redacted.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (clean.length <= MAX_DETAIL_LENGTH) return clean;
  let cut = "";
  for (const char of clean) {
    if (cut.length + char.length > MAX_DETAIL_LENGTH - 1) break;
    cut += char;
  }
  return `${cut}…`;
}
