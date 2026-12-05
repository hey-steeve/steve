export function galleryEnabled(mode: string | undefined, optIn: string | undefined): boolean {
  return mode === "development" || optIn === "1";
}
