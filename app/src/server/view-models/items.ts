/** Server only. Minimal view-model items that screens consume. Each carries `source`. */
import { live, scripted, type Sourced } from "./provenance";

export type DirectoryResultItem = Sourced<{ readonly id: string; readonly name: string }>;
export type CallItem = Sourced<{ readonly id: string; readonly title: string }>;
export type DocumentContentItem = Sourced<{ readonly id: string; readonly name: string }>;
export type SummaryItem = Sourced<{ readonly id: string; readonly documentId: string; readonly text: string }>;
export type SendItem = Sourced<{ readonly id: string; readonly documentId: string }>;

export const directoryResult = (id: string, name: string): DirectoryResultItem => live({ id, name });
export const callItem = (id: string, title: string): CallItem => scripted({ id, title });
export const documentContent = (id: string, name: string): DocumentContentItem => live({ id, name });
export const summaryItem = (id: string, documentId: string, text: string): SummaryItem =>
  scripted({ id, documentId, text });
export const sendItem = (id: string, documentId: string): SendItem => scripted({ id, documentId });
