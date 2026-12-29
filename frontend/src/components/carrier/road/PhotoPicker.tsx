'use client';

import { DELIVERY_PHOTO_ACCEPT, DELIVERY_PHOTO_MAX } from '@/constants/delivery.constants';

const MAX_BYTES = 5 * 1024 * 1024;

/** Up to 3 photos (JPG, PNG, WebP, 5 MB each), taken with the camera or picked. Used at the drop. */
export function PhotoPicker({
  label,
  photos,
  onChange,
  error,
  testId,
}: {
  label: string;
  photos: File[];
  onChange: (files: File[]) => void;
  error?: string;
  testId?: string;
}) {
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter((f) => f.size <= MAX_BYTES && DELIVERY_PHOTO_ACCEPT.includes(f.type));
    onChange([...photos, ...picked].slice(0, DELIVERY_PHOTO_MAX));
  };
  return (
    <div>
      <label className="mb-1 block text-sm font-semibold">
        {label} <span className="font-normal text-ink-muted">(optional, up to {DELIVERY_PHOTO_MAX})</span>
      </label>
      {photos.length < DELIVERY_PHOTO_MAX && (
        <input
          type="file"
          multiple
          accept={DELIVERY_PHOTO_ACCEPT}
          capture="environment"
          data-testid={testId}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
          className="block w-full text-sm"
        />
      )}
      {photos.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-2 text-xs">
          {photos.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="flex items-center gap-1 rounded-btn border border-line-faint px-2 py-1"
            >
              {f.name}
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                className="font-bold text-ink-muted hover:text-ink"
                onClick={() => onChange(photos.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-ink-muted">JPG, PNG or WebP, up to 5 MB each.</p>
      {error && (
        <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

/** JSON when there are no photos; multipart (fields as strings, photos under "photos") when there are. */
export function withPhotos(body: Record<string, string | number | undefined>, photos: File[]): unknown {
  if (!photos.length) return body;
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== '') fd.append(k, String(v));
  for (const p of photos) fd.append('photos', p);
  return fd;
}
