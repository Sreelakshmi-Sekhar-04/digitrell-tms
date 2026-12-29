'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import type { InviteResult } from '@/types/admin.types';

/** Shows the one-time link outside production (so staff can pass it on); in production it explains why there is none. */
export function InviteLink({ invite, who }: { invite: InviteResult; who: string }) {
  const [copied, setCopied] = useState(false);
  if (!invite.inviteUrl)
    return (
      <p className="rounded-btn bg-tone-neutral-bg p-3 text-sm text-ink-muted" data-testid="invite-none">
        {who} will get their set-password link by email once DigitRell email is switched on. Staff never see the link or set a password for them.
      </p>
    );
  return (
    <div className="flex flex-col gap-2 rounded-btn border border-line bg-brand-tint p-3" data-testid="invite-link-box">
      <p className="text-sm">
        Development only: send this one-time link to {who}. It works once and expires in 7 days.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code data-testid="invite-link" className="min-w-0 flex-1 break-all rounded-md bg-surface px-2 py-1.5 text-xs">
          {invite.inviteUrl}
        </code>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(invite.inviteUrl!);
              setCopied(true);
            } catch {
              /* the link is on screen to copy by hand */
            }
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    </div>
  );
}
