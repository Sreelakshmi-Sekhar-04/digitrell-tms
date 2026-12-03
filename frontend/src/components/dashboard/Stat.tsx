export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: 'good' | 'warn' | 'muted';
}) {
  const noteClass = tone === 'good' ? 'text-tone-success' : tone === 'warn' ? 'text-tone-action' : 'text-ink-muted';
  return (
    <div className="rounded-xl border border-line-faint p-3.5">
      <div className="text-[13px] text-ink-muted">{label}</div>
      <div className="tabular mt-1.5 font-display text-2xl font-bold">{value}</div>
      {note && <div className={`mt-1 text-xs ${noteClass}`}>{note}</div>}
    </div>
  );
}
