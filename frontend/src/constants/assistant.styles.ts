/**
 * The assistant's type scale and shared control looks, as class strings. Every size in the chat window comes from
 * here so nothing sits between the steps: header title 14, message text 12.5, chips and rows 12.5, supporting 12,
 * metadata 11, time 10, input 14 (16 on touch so iOS does not zoom). Colours are the Tailwind tokens only.
 * Variant classes are written out in full so Tailwind can see them.
 */
const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

export const TEXT = {
  title: 'text-[14px] font-bold leading-tight',
  body: 'text-[12.5px] leading-[1.4]',
  heading: 'text-[13px] font-bold leading-snug',
  subheading: 'text-[12.5px] font-bold leading-snug',
  option: 'text-[12.5px] leading-tight',
  support: 'text-[12px] leading-snug',
  small: 'text-[11.5px] leading-snug',
  meta: 'text-[11px] leading-snug',
  time: 'text-[10px] leading-none',
  input: `text-[13.5px] [@media(pointer:coarse)]:text-[16px]`,
} as const;

/** One look for every choice: teal text on white, 10 px corners, 36 px with a mouse, 44 px on touch; selected is filled and stays readable. */
const OPTION_BASE = `inline-flex min-h-[28px] max-w-full items-center gap-1.5 rounded-btn border px-2.5 py-1 text-left ${TEXT.option} font-semibold transition-colors ${FOCUS} disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-[44px]`;
export const OPTION_CLASS = `${OPTION_BASE} border-line-strong bg-white text-brand-dark hover:border-brand hover:bg-brand-tint`;
// Selected has its own colour classes (not stacked on OPTION_CLASS): stacked Tailwind colours resolve by stylesheet order.
export const OPTION_SELECTED_CLASS = `${OPTION_BASE} border-brand bg-brand text-white hover:bg-brand-dark disabled:opacity-90`;
export const optionClass = (selected: boolean) => (selected ? OPTION_SELECTED_CLASS : OPTION_CLASS);

/** Small count or note beside a choice. */
export const OPTION_HINT_CLASS = `rounded-full bg-brand-tint px-1.5 text-[11px] font-semibold leading-[16px] text-brand-dark`;
export const OPTION_HINT_SELECTED_CLASS = `rounded-full bg-white/25 px-1.5 text-[11px] font-semibold leading-[16px] text-white`;

const BTN_BASE = `inline-flex min-h-[28px] items-center justify-center gap-1.5 rounded-btn px-3.5 ${TEXT.option} font-semibold ${FOCUS} disabled:cursor-not-allowed disabled:opacity-50 [@media(pointer:coarse)]:min-h-[44px]`;
export const BTN_PRIMARY_CLASS = `${BTN_BASE} bg-brand text-white hover:bg-brand-dark`;
export const BTN_SECONDARY_CLASS = `${BTN_BASE} border border-line-strong bg-white text-brand-dark hover:border-brand hover:bg-brand-tint`;

export const INPUT_CLASS = `h-9 w-full rounded-btn border border-line-strong bg-white px-3 ${TEXT.input} text-ink ${FOCUS} [@media(pointer:coarse)]:h-10`;

/** One assistant message is one card: white, thin border, 14 px corners, no shadow. */
export const CARD_CLASS = 'min-w-0 max-w-full rounded-card border border-line bg-white px-2.5 py-2';
export const CARD_HEAD_CLASS = 'flex flex-wrap items-center gap-2 border-b border-dashed border-line-strong pb-1.5';

export const HEAD_BTN_CLASS = `inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:opacity-50 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10`;
