import { loadDemoPatientMemory } from "@steve/profile";

export function demoPatientFirstName(): string {
  return loadDemoPatientMemory().identity.givenName;
}
