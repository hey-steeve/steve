import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { devOrigins } from "./src/dev-origins";
import { syncBrandIcons } from "./src/sync-brand-icons";
import { syncMascotAppIcons } from "./src/sync-mascot-app-icons";
import { syncMascotWebps } from "./src/sync-mascot-webps";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default async function nextConfig(): Promise<NextConfig> {
  syncBrandIcons();
  await syncMascotAppIcons();
  await syncMascotWebps();
  return {
    output: "standalone",
    reactStrictMode: true,
    transpilePackages: [
      "@steve/action-log",
      "@steve/agenda",
      "@steve/booking",
      "@steve/directory",
      "@steve/health",
      "@steve/inbox",
      "@steve/insights",
      "@steve/profile",
      "@steve/reminders",
      "@steve/shared",
      "@steve/triage",
      "@steve/vault",
      "@steve/voice",
    ],
    serverExternalPackages: ["pdfjs-dist"],
    outputFileTracingIncludes: { "/**": ["../features/vault/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"] },
    outputFileTracingRoot: root,
    allowedDevOrigins: devOrigins,
    agentRules: false,
  };
}
