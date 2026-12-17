/**
 * A small emoji in front of a choice, picked from its wording. Purely visual: it is drawn with CSS (`::before` from
 * `data-icon`) on an aria-hidden span, so a chip's text, accessible name and test selectors stay exactly its label.
 */
const RULES: [RegExp, string][] = [
  [/\bnew (shipment|booking|chat)\b/i, '➕'],
  [/\b(book again|repeat|same as last|previous shipment|use (this|last))\b/i, '🔁'],
  [/\bbook this\b|^confirm\b|^yes\b|^done\b|^accept\b/i, '✅'],
  [/\bedit\b|\bchange\b/i, '✏️'],
  [/\brecent\b|\bpast\b|\bhistory\b/i, '🕘'],
  [/\bbook\b|\bbroadcast\b|\bcontract\b/i, '🚚'],
  [/\btrack\b|\bwhere\b|\blocation\b/i, '📍'],
  [/\bshipments?\b|\bloads?\b|\btrips?\b/i, '📦'],
  [/\bcarriers?\b|\btransporter\b/i, '🤝'],
  [/\bexceptions?\b|\bproblems?\b|\bhold\b|\bdelay/i, '⚠️'],
  [/\bbill|\bpayment|\binvoice|\brate\b|\bquote/i, '💰'],
  [/\bapprov/i, '🛡️'],
  [/\bfleet\b|\btrucks?\b|\bdriver/i, '🚛'],
  [/\bpod\b|\bproof\b|\bupload/i, '📄'],
  [/\bperformance\b|\breport/i, '📊'],
  [/\bmenu\b|\bhome\b/i, '🏠'],
  [/\bask\b|\bsomething else\b/i, '💬'],
  [/\bcancel\b|^no\b|\bstop\b/i, '✖️'],
  [/\btry again\b|\bretry\b/i, '🔄'],
];

export function chipIcon(label: string): string | null {
  // A label that already starts with a symbol or emoji ("+ New shipment") keeps its own.
  if (/^[^\p{L}\p{N}]/u.test(label.trim())) return null;
  for (const [re, icon] of RULES) if (re.test(label)) return icon;
  return null;
}

/** The span that shows the icon; its content comes from CSS so it is not part of the chip's text. */
export const CHIP_ICON_CLASS = 'shrink-0 text-[15px] leading-none before:content-[attr(data-icon)]';
