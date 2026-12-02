/** A small label, value and note tile. */
export function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-line-faint p-3.5">
      <div className="text-[13px] text-ink-muted">{label}</div>
      <div className="mt-1 font-display text-[22px] font-bold tabular">{value}</div>
      {note && <div className="mt-0.5 text-xs text-ink-muted">{note}</div>}
    </div>
  );
}
