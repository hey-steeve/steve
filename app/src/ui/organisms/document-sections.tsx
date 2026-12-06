import { Heading, ProvenanceTag, Text } from "../atoms";

type DocumentSection = {
  id: string;
  heading: string;
  text: string;
  source: "live" | "scripted";
};

/** Reading-order text sections of one document. Each section carries its own provenance. */
export function DocumentSections({ sections }: { sections: readonly DocumentSection[] }) {
  return (
    <div className="ui-document-sections">
      {sections.map(({ id, heading, text, source }) => (
        <section key={id} className="ui-document-sections__section" data-item-id={id}>
          <Heading level={2}>{heading}</Heading>
          <p className="ui-document-sections__text"><Text>{text}</Text></p>
          <ProvenanceTag source={source} />
        </section>
      ))}
    </div>
  );
}
