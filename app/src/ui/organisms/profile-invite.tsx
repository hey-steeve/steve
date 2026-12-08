import { Button, CardSurface, Heading, Text } from "../atoms";

type ProfileInviteProps = {
  title: string;
  description: string;
  code: string;
  shareLabel: string;
  summary: string;
  status: string | null;
  onShare: () => void;
};

export function ProfileInvite({ title, description, code, shareLabel, summary, status, onShare }: ProfileInviteProps) {
  return (
    <section className="ui-profile-invite" aria-label={title}>
      <CardSurface>
        <Heading level={2}>{title}</Heading>
        <p><Text variant="caption">{description}</Text></p>
        <div className="ui-profile-invite__code">
          <strong>{code}</strong>
          <Button variant="secondary" leadingIcon="share" onClick={onShare}>{shareLabel}</Button>
        </div>
        <p><Text variant="caption">{summary}</Text></p>
        {status !== null && <p role="status"><Text variant="caption">{status}</Text></p>}
      </CardSurface>
    </section>
  );
}
