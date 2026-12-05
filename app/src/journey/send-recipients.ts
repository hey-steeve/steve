/** Server only. Synthetic send recipients: the client picks an id, never an address. */
export type SendRecipient = { readonly id: string; readonly label: string; readonly email: string };

export const syntheticSendRecipients: readonly SendRecipient[] = Object.freeze([
  Object.freeze({ id: "demo-recipient-alpha", label: "Dr Synthetic Alpha", email: "alpha@example.com" }),
  Object.freeze({ id: "demo-recipient-beta", label: "Dr Synthetic Beta", email: "beta@example.com" }),
  Object.freeze({ id: "demo-recipient-gamma", label: "Dr Synthetic Gamma", email: "gamma@practice.test" }),
]);

const LOCAL_PART = /^[A-Za-z0-9+_-]+(?:\.[A-Za-z0-9+_-]+)*$/;
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

export function isSyntheticEmail(email: unknown): email is string {
  if (typeof email !== "string" || email.length > 254) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, rawDomain] = parts;
  if (local === undefined || rawDomain === undefined || !LOCAL_PART.test(local)) return false;
  const labels = rawDomain.toLowerCase().split(".");
  if (!labels.every((label) => DOMAIN_LABEL.test(label))) return false;
  return labels.join(".") === "example.com" || (labels.length >= 2 && labels[labels.length - 1] === "test");
}

const blank = (value: unknown): boolean => typeof value !== "string" || value.trim() === "";

export function createRecipientDirectory(recipients: readonly SendRecipient[]) {
  if (!Array.isArray(recipients) || recipients.length === 0) throw new TypeError("send recipients: empty list");
  const byId = new Map<string, SendRecipient>();
  for (const entry of recipients) {
    const { id, label, email } = entry;
    if (blank(id) || blank(label)) throw new TypeError("send recipients: blank id or label");
    if (byId.has(id)) throw new TypeError("send recipients: duplicate id");
    if (!isSyntheticEmail(email)) throw new TypeError("send recipients: non-synthetic email");
    byId.set(id, Object.freeze({ id, label, email }));
  }
  return {
    resolve: (id: unknown): SendRecipient | undefined => (typeof id === "string" ? byId.get(id) : undefined),
    list: (): readonly { id: string; label: string }[] => [...byId.values()].map(({ id, label }) => ({ id, label })),
  };
}
