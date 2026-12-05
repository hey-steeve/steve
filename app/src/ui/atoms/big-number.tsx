import { useId } from "react";

type BigNumberProps = {
  value: number | string;
  caption?: string;
};

export function BigNumber({ value, caption }: BigNumberProps) {
  const captionId = useId();
  const hasCaption = Boolean(caption?.trim());
  return (
    <figure className="ui-big-number" aria-labelledby={hasCaption ? captionId : undefined}>
      <span className="ui-big-number__value">{value}</span>
      {hasCaption && <figcaption id={captionId}>{caption}</figcaption>}
    </figure>
  );
}
