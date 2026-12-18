'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatState } from '@/hooks/useDriverChat';
import type { DriverErrorKind } from '@/types/driver-chat.types';
import { POD_MAX_BYTES, shrinkPhoto } from '@/utils/driver-chat.utils';
import { BigButton, Icon, Problem, controlClass } from './parts';

/** The photo of the signed LR: take it, look at it, send it. */
export function PodCard({ chat, t }: { chat: DriverChatState; t: DriverCopy }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  /** A refusal found on the phone, before anything is sent. */
  const [refused, setRefused] = useState<DriverErrorKind | null>(null);
  /** The file the server answered about: its message goes when another file is chosen. */
  const [sent, setSent] = useState<File | null>(null);
  const busy = preparing || !!chat.sending;

  useEffect(() => {
    if (!file?.type.startsWith('image/')) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      setFile(f);
      setRefused(null);
    }
    e.target.value = ''; // so the same file can be chosen again
  };

  const send = async () => {
    if (!file) return;
    let photo: Blob = file;
    if (file.size > POD_MAX_BYTES) {
      if (file.type === 'application/pdf') return setRefused('fileTooBig');
      setPreparing(true);
      const smaller = await shrinkPhoto(file);
      setPreparing(false);
      // A photo this phone cannot open is not one we can send: the wrong kind of file, not a big one.
      if (!smaller) return setRefused('fileType');
      if (smaller.size > POD_MAX_BYTES) return setRefused('fileTooBig');
      photo = smaller;
    }
    const form = new FormData();
    form.append('photo', photo, photo === file ? file.name : 'pod.jpg');
    setSent(file);
    await chat.send('POD', '/pod', { body: form });
  };

  const serverError = chat.error?.type === 'POD' && sent === file ? chat.error.kind : null;
  const error = refused ?? serverError;

  return (
    <div className="flex flex-col gap-3">
      {/* Before the label so the label can show its focus; the label is the button. */}
      <input
        id="driver-photo"
        type="file"
        accept="image/*,application/pdf"
        onChange={choose}
        disabled={busy}
        className="peer sr-only"
      />
      {file &&
        (preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt=""
            onError={() => setPreview(null)}
            className="max-h-[260px] w-full rounded-btn border border-line-strong bg-canvas object-contain"
          />
        ) : (
          <p className="flex items-center gap-2 text-base [overflow-wrap:anywhere]">
            <Icon name="paper" />
            <span className="min-w-0">{file.name}</span>
          </p>
        ))}
      {error && <Problem>{t.errors[error]}</Problem>}
      {file && (
        <BigButton primary icon="check" onClick={send} disabled={busy} busyText={busy && t.sending}>
          {t.button.POD}
        </BigButton>
      )}
      <label
        htmlFor="driver-photo"
        className={`${controlClass(!file)} cursor-pointer peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:opacity-60`}
      >
        <Icon name="camera" />
        <span className="min-w-0">{file ? t.photo.change : t.photo.choose}</span>
      </label>
    </div>
  );
}
