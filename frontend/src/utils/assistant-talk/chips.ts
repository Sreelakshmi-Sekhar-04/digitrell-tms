/** One ordered list of everything a reply offers, and the split into the two shown choices and More options. */
import type { GuideBlock, GuideChip, GuideOption } from '@/types/assistant.types';

/** How many choices a message shows before More options. */
export const VISIBLE_CHOICES = 2;

const fromOption = (o: GuideOption, kind: GuideChip['kind']): GuideChip => ({
  kind,
  label: o.label,
  value: o.value ?? o.label,
  hint: o.hint,
  sub: o.sub,
  suggested: o.suggested,
  intent: o.intent,
});

/**
 * Records, options, links and navigation as one list, in that order. A reply with a primary link and no options
 * has the link first (it is the one useful thing to do).
 */
export function mergeChips(block: GuideBlock | undefined | null): GuideChip[] {
  if (!block) return [];
  if (block.chips) return block.chips;
  const records: GuideChip[] = (block.records ?? []).map((r) => ({
    kind: 'record',
    label: r.title,
    value: r.title,
    sub: r.subtitle,
    intent: r.intent,
    record: r,
  }));
  const options = (block.options ?? []).map((o) => fromOption(o, 'option'));
  const links: GuideChip[] = (block.links ?? []).map((l) => ({
    kind: 'link',
    label: l.label,
    value: l.label,
    href: l.href,
    primary: l.primary,
  }));
  const nav = (block.nav ?? []).map((o) => fromOption(o, 'nav'));
  const primary = links.filter((l) => l.primary);
  if (primary.length && options.length === 0) return [...primary, ...records, ...links.filter((l) => !l.primary), ...nav];
  return [...records, ...options, ...links, ...nav];
}

/** The first two choices, and the rest (behind More options). */
export function splitChips(chips: GuideChip[]): { shown: GuideChip[]; rest: GuideChip[] } {
  // A list of exactly three would hide one choice behind a chip: the third has to be reached through More anyway.
  return { shown: chips.slice(0, VISIBLE_CHOICES), rest: chips.slice(VISIBLE_CHOICES) };
}

/** The label a user bubble shows for a chip. */
export const saidFor = (c: Pick<GuideChip, 'label' | 'kind'>) => c.label.replace(/^← /, '').replace(/^Repeat: /, 'Repeat: ');

/** Chips from plain strings (the AI's suggestions), said as typed text. */
export const suggestionChips = (items: string[]): GuideChip[] =>
  items.map((s) => ({ kind: 'option', label: s, value: s, intent: { kind: 'say', text: s } }));

/** Separates the parts of a custom place carried in one intent argument ("pickup", then what was typed, or the saved address). */
export const PLACE_SEP = '\u001f';
