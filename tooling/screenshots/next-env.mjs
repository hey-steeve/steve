import { createRequire } from "node:module";

// Next loads dotenv files on startup. Replace its loader in the capture process and its workers.
const requireFromApp = createRequire(new URL("../../app/package.json", import.meta.url));
const requireFromNext = createRequire(requireFromApp.resolve("next/package.json"));
const envPath = requireFromNext.resolve("@next/env");
const nextEnv = requireFromNext(envPath);
requireFromNext.cache[envPath].exports = {
  ...nextEnv,
  loadEnvConfig: () => ({ combinedEnv: process.env, loadedEnvFiles: [] }),
};
