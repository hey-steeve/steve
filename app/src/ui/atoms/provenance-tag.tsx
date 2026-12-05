"use client";

import { Tag } from "./tag";

/** Shows the Demo tag unless the data is live. Unknown values fail closed (tagged). */
export function ProvenanceTag({ source }: { source: "live" | "scripted" }) {
  return source !== "live" ? <Tag variant="demo" /> : null;
}
