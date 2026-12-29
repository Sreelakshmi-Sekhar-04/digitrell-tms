'use client';

import { useState } from 'react';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { BTN_PRIMARY_CLASS, CARD_CLASS, CARD_HEAD_CLASS, INPUT_CLASS, TEXT } from '@/constants/assistant.styles';
import { mergeChips, saidFor } from '@/utils/assistant-talk/chips';
import { dayLabel, timeLabel } from '@/utils/assistant-talk/parse';
import type { GuideBlock as Block, GuideChip, GuideIntent } from '@/types/assistant.types';
import { AddressForm } from './CustomInputs';
import { OptionList } from './OptionList';
import { SuggestionChips } from './SuggestionChips';

interface Props {
  block: Block;
  /** Runs a tapped choice; `said` is the text for the user's bubble. */
  onPick: (intent: GuideIntent, said: string) => void;
  onNavigate: () => void;
  /** Opens More options for the message this block belongs to. */
  onMore: () => void;
  expanded?: boolean;
  disabled?: boolean;
  isSelected?: (chip: GuideChip) => boolean;
  isLive?: (intent: GuideIntent | undefined) => boolean;
  /** Choices of this message already taken: ticked and not tappable again. */
  chosen?: string[];
}

/** A date, time or date-time input answering the open question. */
function Picker({ picker, onPick, disabled }: { picker: NonNullable<Block['picker']>; onPick: Props['onPick']; disabled?: boolean }) {
  const [v, setV] = useState(picker.value ?? '');
  const type = picker.kind === 'date' ? 'date' : picker.kind === 'time' ? 'time' : 'datetime-local';
  const submit = () => {
    if (!v) return;
    let value = v;
    let said = v;
    if (picker.kind === 'date') said = dayLabel(v);
    else if (picker.kind === 'time') {
      said = timeLabel(v);
      if (picker.key === 'reportingAt' && picker.day) value = `${picker.day}T${v}`;
    } else said = `${dayLabel(v.slice(0, 10))}, ${timeLabel(v.slice(11, 16))}`;
    onPick({ kind: 'answer', talk: picker.talk, key: picker.key, value }, said);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="mt-1.5 flex items-center gap-2"
    >
      <input
        type={type}
        value={v}
        min={picker.kind === 'time' ? undefined : picker.min}
        max={picker.kind === 'time' ? undefined : picker.max}
        onChange={(e) => setV(e.target.value)}
        aria-label={picker.label}
        data-testid="assistant-picker"
        disabled={disabled}
        className={`${INPUT_CLASS} min-w-0 flex-1 [@media(pointer:coarse)]:!h-11`}
      />
      <button type="submit" disabled={disabled || !v} data-testid="assistant-picker-ok" className={BTN_PRIMARY_CLASS}>
        OK
      </button>
    </form>
  );
}

/** A one-time driver app link with Copy. */
function InviteLink({ url }: { url: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <input
        readOnly
        value={url}
        aria-label="Invite link"
        data-testid="assistant-invite-link"
        onFocus={(e) => e.currentTarget.select()}
        className={`${INPUT_CLASS} min-w-0 flex-1 [@media(pointer:coarse)]:!h-11`}
      />
      <button
        type="button"
        data-testid="assistant-invite-copy"
        className={BTN_PRIMARY_CLASS}
        onClick={() =>
          void navigator.clipboard.writeText(url).then(
            () => setCopied('Copied'),
            () => setCopied('Select and copy'),
          )
        }
      >
        {copied ?? 'Copy link'}
      </button>
    </div>
  );
}

/** The click-first part of an assistant reply: a summary card, then the choices (two and More options), a list or a picker. */
export function GuideBlock({ block, onPick, onNavigate, onMore, expanded, disabled, isSelected, isLive, chosen }: Props) {
  const live = (c: GuideChip) => !chosen?.includes(c.label) && (isLive ? isLive(c.intent) : true);
  const pick = (c: GuideChip) => c.intent && onPick(c.intent, saidFor(c));
  const chips = mergeChips(block);

  return (
    <div className="flex flex-col" data-testid="assistant-guide">
      {block.detail && (
        <section data-testid="assistant-guide-detail" aria-label={block.detail.title} className={`mt-1.5 ${CARD_CLASS}`}>
          <header className={CARD_HEAD_CLASS}>
            <h4 className={`${TEXT.subheading} text-ink`}>{block.detail.title}</h4>
            {block.detail.status && <TripStatusChip status={block.detail.status} />}
            {block.detail.badge && <Chip tone={block.detail.tone}>{block.detail.badge}</Chip>}
          </header>
          <dl className="flex flex-col gap-0.5 pt-1.5 text-[13px] leading-snug text-ink-soft">
            {block.detail.lines.map((l) => (
              <div key={l.label} className="break-words" data-testid="assistant-guide-line">
                <dt className="inline font-semibold text-ink">{l.label}: </dt>
                <dd className="inline">{l.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {block.invite && <InviteLink url={block.invite.url} />}

      {block.picker && <Picker picker={block.picker} onPick={onPick} disabled={disabled || (isLive ? !isLive({ kind: 'resume', talk: block.picker.talk }) : false)} />}

      {block.newAddress && <AddressForm form={block.newAddress} onPick={onPick} disabled={disabled || (isLive ? !isLive({ kind: 'resume', talk: block.newAddress.talk }) : false)} />}

      {block.list && (
        <OptionList items={block.list} onPick={pick} disabled={disabled} isSelected={isSelected} isLive={live} onNavigate={onNavigate} />
      )}

      {block.multi && !block.chips && (
        <OptionList
          items={[]}
          onPick={pick}
          disabled={disabled}
          isLive={live}
          onNavigate={onNavigate}
          multi={{
            items: block.multi.options,
            extras: block.multi.extras,
            onDone: (ticked) => {
              const m = block.multi!;
              const joined = ticked.map((c) => (c.intent && 'value' in c.intent ? c.intent.value : c.label)).join(m.key === 'contracts' ? ',' : '\u001f');
              onPick({ kind: 'answer', talk: m.talk, key: m.key, value: joined }, ticked.map((c) => c.label).join(', '));
            },
          }}
        />
      )}

      {!block.list && !(block.multi && !block.chips) && chips.length > 0 && (
        <SuggestionChips chips={chips} visible={block.visible} onPick={pick} onMore={onMore} expanded={expanded} disabled={disabled} isSelected={isSelected} isLive={live} onNavigate={onNavigate} />
      )}
    </div>
  );
}
