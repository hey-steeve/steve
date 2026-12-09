/** Demo only. Read on every request. Exactly "1" turns it on. */
export const demoModeOn = (): boolean => process.env["STEVE_DEMO_MODE"] === "1";
