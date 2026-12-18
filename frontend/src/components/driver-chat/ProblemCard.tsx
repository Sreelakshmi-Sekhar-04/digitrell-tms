'use client';

import { useState } from 'react';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatState } from '@/hooks/useDriverChat';
import type { ProblemKind } from '@/types/driver-chat.types';
import {
  BigButton,
  NOW_HEADING,
  ChoiceTile,
  Field,
  FieldError,
  INPUT_CLASS,
  Icon,
  Problem,
  type IconName,
} from './parts';

const KINDS: { kind: ProblemKind; icon: IconName }[] = [
  { kind: 'BREAKDOWN', icon: 'tool' },
  { kind: 'ACCIDENT', icon: 'alert' },
  { kind: 'DELAY', icon: 'clock' },
  { kind: 'OTHER', icon: 'more' },
];

/** A problem on the road: what kind, and what happened. It takes the place of the step until it is sent. */
export function ProblemCard({ chat, t, onBack }: { chat: DriverChatState; t: DriverCopy; onBack: () => void }) {
  const [kind, setKind] = useState<ProblemKind | null>(null);
  const [what, setWhat] = useState('');
  const [missing, setMissing] = useState<'kind' | 'what' | null>(null);

  const submit = () => {
    const gap = !kind ? 'kind' : !what.trim() ? 'what' : null;
    setMissing(gap);
    if (gap || !kind) return;
    chat.send(`PROBLEM_${kind}`, '/problems', { json: { kind, description: what.trim() } });
  };
  const error = kind && chat.error?.type === `PROBLEM_${kind}` ? chat.error.kind : null;
  const whatMissing = missing === 'what' && !what.trim();

  return (
    <>
      <fieldset>
        <legend id="driver-now" tabIndex={-1} className={`${NOW_HEADING} mb-3 text-xl`}>
          {t.problem.ask}
        </legend>
        <div className="grid grid-cols-2 gap-2.5">
          {KINDS.map((k) => (
            <ChoiceTile key={k.kind} name="problem" checked={kind === k.kind} onPick={() => setKind(k.kind)}>
              <Icon name={k.icon} />
              {t.problem.kinds[k.kind]}
            </ChoiceTile>
          ))}
        </div>
        {missing === 'kind' && !kind && <FieldError>{t.problem.kindMissing}</FieldError>}
      </fieldset>
      <Field id="driver-what" label={t.problem.what} error={whatMissing && t.problem.whatMissing}>
        <textarea
          id="driver-what"
          rows={2}
          value={what}
          maxLength={200}
          aria-invalid={whatMissing}
          aria-describedby={whatMissing ? 'driver-what-err' : undefined}
          onChange={(e) => setWhat(e.target.value)}
          className={INPUT_CLASS}
        />
      </Field>
      {error && <Problem>{t.errors[error]}</Problem>}
      <BigButton
        primary
        onClick={submit}
        disabled={!!chat.sending}
        busyText={!!chat.sending?.startsWith('PROBLEM_') && t.sending}
      >
        {t.problem.send}
      </BigButton>
      <BigButton onClick={onBack} disabled={!!chat.sending}>
        {t.back}
      </BigButton>
    </>
  );
}
