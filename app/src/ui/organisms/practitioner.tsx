import Form from "next/form";
import { Button, Heading, ProvenanceTag, Text } from "../atoms";
import { ListRow } from "../molecules";

type PractitionerView = {
  id: string;
  name: string;
  specialty: string;
  location: string;
  addressLine?: string | undefined;
  source: "live" | "scripted";
};

type PractitionerResult = PractitionerView & { href: string; distance?: string | undefined };

export function PractitionerResults({ label, items }: { label: string; items: readonly PractitionerResult[] }) {
  return (
    <ul className="ui-practitioner-results" role="list" aria-label={label}>
      {items.map((item) => (
        <li key={JSON.stringify([item.id, item.location, item.addressLine])} data-item-id={item.id}>
          <ListRow icon="calendar" tone="lavender" href={item.href} title={item.name}
            subtitle={[item.specialty, item.location, item.distance].filter(Boolean).join(" · ")}>
            <ProvenanceTag source={item.source} />
          </ListRow>
        </li>
      ))}
    </ul>
  );
}

export function PractitionerDetail({ item, sector, phone }: {
  item: PractitionerView; sector: string; phone?: string | undefined;
}) {
  return (
    <article className="ui-practitioner-detail" data-item-id={item.id}>
      <Heading level={2}>{item.name}</Heading>
      <ProvenanceTag source={item.source} />
      <Text>{item.specialty}</Text>
      <Text>{[item.addressLine, item.location].filter(Boolean).join(", ")}</Text>
      <Text>{sector}</Text>
      {phone && <Text>{phone}</Text>}
    </article>
  );
}

export function BookingCallButton({ label, onClick, pending = false }: { label: string; onClick?: () => void; pending?: boolean }) {
  return <Button leadingIcon="phone" onClick={onClick} disabled={pending} loading={pending}>{label}</Button>;
}

export function PractitionerSearch({ action, labels, values, error }: {
  action: string;
  labels: { specialty: string; example: string; postalCode: string; submit: string };
  values: { specialty?: string | undefined; postalCode?: string | undefined };
  error?: string | undefined;
}) {
  return (
    <Form action={action} className="ui-practitioner-search" role="search">
      <label className="ui-search-field">
        <Text variant="label">{labels.specialty}</Text>
        <span className="ui-search-field__control">
          <input type="search" name="specialty" defaultValue={values.specialty} placeholder={labels.example} maxLength={80} required />
        </span>
      </label>
      <label className="ui-search-field">
        <Text variant="label">{labels.postalCode}</Text>
        <span className="ui-search-field__control">
          <input name="postalCode" inputMode="numeric" autoComplete="postal-code" defaultValue={values.postalCode}
            pattern="[0-9]{5}" maxLength={5} required />
        </span>
      </label>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" leadingIcon="search">{labels.submit}</Button>
    </Form>
  );
}
