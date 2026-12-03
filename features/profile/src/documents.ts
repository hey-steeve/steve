export const DOCUMENT_KINDS = ["lab-report", "letter", "prescription"] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export type ProfileDocument = {
  readonly id: string;
  readonly title: string;
  readonly kind: DocumentKind;
  readonly issuedOn: string;
  readonly text: string;
  readonly synthetic: true;
};

export function findDocument(
  documents: readonly ProfileDocument[],
  id: string,
): ProfileDocument | undefined {
  return documents.find((document) => document.id === id);
}
