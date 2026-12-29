'use client';

import { useRef, useState } from 'react';
import { ALL_PAPERS, PAPERS } from '@/constants/carrier.constants';
import { checkDocFile, guessPaper, validatePicks } from '@/utils/carrier-doc.utils';
import type { DocPick } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';

let seq = 0;

/** One control for all papers: pick or drop several files, then say which paper each one is. */
export function PapersUpload({
  picks,
  onChange,
  canEdit,
  busy,
  error,
  onConfirm,
}: {
  picks: DocPick[];
  onChange: (p: DocPick[]) => void;
  canEdit: boolean;
  busy: boolean;
  error: string;
  /** Existing truck only: uploads the picks now. A new truck uploads after Save. */
  onConfirm?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [fileError, setFileError] = useState('');
  if (!canEdit) return null;

  const add = (list: FileList | File[]) => {
    const next: DocPick[] = [];
    const bad: string[] = [];
    for (const f of Array.from(list)) {
      const e = checkDocFile(f);
      if (e) bad.push(`${f.name}: ${e}`);
      else next.push({ id: `p${++seq}`, file: f, paper: guessPaper(f.name) });
    }
    setFileError(bad.join(' '));
    if (next.length) onChange([...picks, ...next]);
  };
  const problem = error || (picks.length > 0 && picks.every((p) => p.paper) ? validatePicks(picks) : '');

  return (
    <div className="mb-3" data-testid="papers-upload">
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-label="Upload papers"
        data-testid="papers-input"
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add(e.dataTransfer.files);
        }}
        className={`flex flex-wrap items-center gap-3 rounded-card border border-dashed px-3 py-3 text-xs text-ink-muted ${drag ? 'border-brand' : 'border-line'}`}
      >
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
          Upload papers
        </Button>
        <span>Choose several photos or PDFs at once, or drop them here. JPG, PNG, WebP or PDF, up to 5 MB each.</span>
      </div>
      {fileError && (
        <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger-ink">
          {fileError}
        </p>
      )}
      {picks.length > 0 && (
        <ul className="mt-2 space-y-2" aria-label="Files to upload">
          {picks.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="max-w-[12rem] truncate font-medium text-ink-soft" title={p.file.name}>
                {p.file.name}
              </span>
              <select
                aria-label={`Which paper is ${p.file.name}?`}
                value={p.paper}
                disabled={busy}
                onChange={(e) => onChange(picks.map((x) => (x.id === p.id ? { ...x, paper: e.target.value } : x)))}
                className="min-h-[32px] rounded-btn border border-line bg-surface px-2 text-xs"
              >
                <option value="">Which paper?</option>
                {PAPERS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
                <option value={ALL_PAPERS}>All papers in one file</option>
              </select>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => onChange(picks.filter((x) => x.id !== p.id))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger-ink">
          {problem}
        </p>
      )}
      {onConfirm && picks.length > 0 && (
        <Button
          type="button"
          size="sm"
          className="mt-2"
          loading={busy}
          onClick={onConfirm}
        >{`Upload ${picks.length} file${picks.length > 1 ? 's' : ''}`}</Button>
      )}
    </div>
  );
}
