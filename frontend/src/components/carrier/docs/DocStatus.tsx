/** Compact per-paper status under a date field. */
export function DocStatus({
  saved,
  pendingName,
  canEdit,
  busy,
  onView,
  onRemove,
}: {
  saved: { fileName: string } | null;
  pendingName: string | null;
  canEdit: boolean;
  busy: boolean;
  onView: () => void;
  onRemove: () => void;
}) {
  if (pendingName)
    return (
      <div className="mt-1 text-xs text-ink-soft">
        &#128206; <span className="font-medium">{pendingName}</span>{' '}
        <span className="text-ink-muted">(not uploaded yet)</span>
      </div>
    );
  if (!saved) return <div className="mt-1 text-xs text-ink-muted">No file</div>;
  const link = 'font-semibold text-brand underline-offset-2 hover:underline disabled:opacity-50';
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-ink-soft">
      <span>&#128206;</span>
      <span className="max-w-[10rem] truncate font-medium" title={saved.fileName}>
        {saved.fileName}
      </span>
      <span className="text-ink-muted">·</span>
      <button type="button" className={link} disabled={busy} onClick={onView}>
        View
      </button>
      {canEdit && (
        <>
          <span className="text-ink-muted">·</span>
          <button type="button" className={link} disabled={busy} onClick={onRemove}>
            Remove
          </button>
        </>
      )}
    </div>
  );
}
