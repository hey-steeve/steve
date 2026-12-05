import { useId } from "react";

type BigNumberProps = {
  value: number | string;
  caption?: string;
};

export function BigNumber({ value, caption }: BigNumberProps) {
  const captionId = useId();
  return (
    <figure className="ui-big-number" aria-labelledby={caption ? captionId : undefined}>
      <span className="ui-big-number__value">{value}</span>
      {caption && <figcaption id={captionId}>{caption}</figcaption>}
    </figure>
  );
}
