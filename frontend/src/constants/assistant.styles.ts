/**
 * The assistant's type scale and shared control looks, as class strings. Every size in the chat panel comes from
 * here so nothing sits between the steps: title 18, text 14, options 13, headings 14-15, supporting 12-13,
 * input 14 (16 on touch so iOS does not zoom), metadata 11-12. Colours are the Tailwind tokens only. Variant classes are written out in full so Tailwind can see them.
 */
const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

export const TEXT = {
  title: 'text-[18px] font-bold leading-tight',
  welcome: 'text-[20px] font-bold leading-tight',
  body: 'text-[14px] leading-[1.5]',
  heading: 'text-[15px] font-bold leading-snug',
  subheading: 'text-[14px] font-bold leading-snug',
  option: 'text-[13px]',
  support: 'text-[13px] leading-snug',
  small: 'text-[12px] leading-snug',
  meta: 'text-[11px] leading-snug',
  input: `text-[14px] [@media(pointer:coarse)]:text-[16px]`,
} as const;

/** One look for every option, chip, quick reply and navigation pill; selected is filled. 32 px mouse, 44 px touch. */
const OPTION_BASE = `inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 text-left ${TEXT.option} font-medium transition-colors ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 [@media(pointer:coarse)]:min-h-[44px]`;
export const OPTION_CLASS = `${OPTION_BASE} border-line-strong bg-white text-ink hover:border-brand hover:bg-brand-tint hover:text-brand-dark`;
// Selected has its own colour classes (not stacked on OPTION_CLASS): stacked Tailwind colours resolve by stylesheet order.
export const OPTION_SELECTED_CLASS = `${OPTION_BASE} border-brand bg-brand text-white hover:bg-brand-dark`;
export const optionClass = (selected: boolean) => (selected ? OPTION_SELECTED_CLASS : OPTION_CLASS);

/** Small count or note beside an option label. */
export const OPTION_HINT_CLASS = `rounded-full bg-brand-tint px-1.5 text-[12px] font-semibold leading-[18px] text-brand-dark`;

const BTN_BASE = `inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-btn px-3.5 ${TEXT.option} font-semibold ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 [@media(pointer:coarse)]:min-h-[44px]`;
export const BTN_PRIMARY_CLASS = `${BTN_BASE} bg-brand text-white hover:bg-brand-dark`;
export const BTN_SECONDARY_CLASS = `${BTN_BASE} border border-line-strong bg-white text-ink hover:border-brand hover:bg-brand-tint`;
export const BTN_GHOST_CLASS = `${BTN_BASE} font-medium text-ink-muted hover:text-ink hover:underline`;

export const INPUT_CLASS = `h-9 w-full rounded-btn border border-line-strong bg-white px-3 ${TEXT.input} text-ink ${FOCUS} [@media(pointer:coarse)]:h-11`;

export const CARD_CLASS = 'overflow-hidden rounded-xl border border-line bg-white shadow-sm';
export const CARD_HEAD_CLASS = 'flex flex-wrap items-center gap-2 border-b border-line bg-brand-soft px-3 py-2';

export const HEAD_BTN_CLASS = `inline-flex h-9 min-w-[36px] items-center justify-center gap-1.5 rounded-lg px-2 ${TEXT.small} font-semibold text-ink-soft hover:bg-brand-tint hover:text-brand-dark ${FOCUS} [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-[44px]`;
