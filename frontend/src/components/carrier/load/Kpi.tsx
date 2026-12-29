/** One fact of the offer's fact strip: label, value, note. */
export function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="tabular text-2xl font-[650]">{value}</div>
      {note && <div className="break-words text-xs text-ink-muted">{note}</div>}
    </div>
  );
}
