import { themeCss } from "../tokens";

export function ThemeStyle() {
  return <style>{`:root{${themeCss()}}`}</style>;
}
