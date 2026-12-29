import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

/** Shown after an invite is created: the one-time link to send. */
export function UserInviteReady({ invite }: { invite: { name: string; url: string } }) {
  const toast = useToast();
  return (
    <div className="flex flex-col gap-4 text-sm leading-relaxed">
      <p className="rounded-card bg-tone-success-bg px-4 py-3 text-tone-success-ink">
        <strong>{invite.name} can now join.</strong> Send them this link by email. It works once and expires in 7 days.
      </p>
      <TextField label="Invite link" readOnly value={invite.url} onFocus={(e) => e.currentTarget.select()} />
      <Button
        variant="secondary"
        className="self-start"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(invite.url);
            toast({ tone: 'success', title: 'Link copied.' });
          } catch {
            toast({ tone: 'info', title: 'Select the link and copy it.' });
          }
        }}
      >
        Copy link
      </Button>
    </div>
  );
}
