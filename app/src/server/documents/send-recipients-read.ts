/** Server only. Reads the synthetic send recipients: id and label, never an address. */
import type { DemoRuntime } from "../demo/demo-runtime.ts";

export type SendRecipientOption = { readonly id: string; readonly label: string };

export async function readSendRecipients(demo: DemoRuntime): Promise<readonly SendRecipientOption[]> {
  try {
    const list = await demo.read((runtime) => runtime.listSendRecipients());
    return list.map(({ id, label }) => ({ id, label }));
  } catch {
    return [];
  }
}
