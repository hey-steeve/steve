export const MAX_DETAIL_LENGTH = 200;

const REDACTED = "[redacted]";
const patterns: readonly RegExp[] = [
  /xai-[A-Za-z0-9_-]{8,}/gi,
  /sk-ant-[A-Za-z0-9_-]{8,}/gi,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /[\p{L}\p{M}\p{N}._%+-]+@[\p{L}\p{M}\p{N}.-]+\.(?:[xX][nN]--[A-Za-z0-9-]+|[\p{L}\p{M}]{2,})/gu,
  /\d(?:[ .()/-]{0,2}\d){8,}/g,
];

export function sanitizeDetail(detail: string): string {
  const normalised = detail
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  const clean = patterns.reduce(
    (text, pattern) => text.replace(pattern, REDACTED),
    normalised,
  );
  if (clean.length <= MAX_DETAIL_LENGTH) return clean;
  let cut = "";
  for (const char of clean) {
    if (cut.length + char.length > MAX_DETAIL_LENGTH - 1) break;
    cut += char;
  }
  return `${cut}…`;
}
