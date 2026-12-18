'use client';

import { useState } from 'react';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatState } from '@/hooks/useDriverChat';
import { BigButton, Field, INPUT_CLASS, Problem } from './parts';

/** Reads the location only on a tap. When the phone does not give it, the driver types the place name. */
export function LocationButton({ chat, t }: { chat: DriverChatState; t: DriverCopy }) {
  const shared = chat.view!.timeline.filter((e) => e.type === 'LOCATION').length;
  const [finding, setFinding] = useState(false);
  /** The box is open while no new location has arrived since it opened. */
  const [typingSince, setTypingSince] = useState<number | null>(null);
  const [place, setPlace] = useState('');
  const [missing, setMissing] = useState(false);
  const typing = typingSince === shared;
  const sending = chat.sending === 'LOCATION' && t.sending;

  const save = (location: string) =>
    chat.send('LOCATION', '/events', { json: { type: 'LOCATION', location: location.slice(0, 80) } });
  const typeInstead = () => {
    setFinding(false);
    setPlace('');
    setMissing(false);
    setTypingSince(shared);
  };
  const share = () => {
    if (!navigator.geolocation) return typeInstead();
    setFinding(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFinding(false);
        save(`${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`);
      },
      typeInstead,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };
  const sendPlace = () => {
    const name = place.trim();
    setMissing(!name);
    if (name) save(name);
  };
  const error = chat.error?.type === 'LOCATION' && <Problem>{t.errors[chat.error.kind]}</Problem>;

  if (!typing)
    return (
      <>
        {error}
        <BigButton
          icon="pin"
          onClick={share}
          disabled={finding || !!chat.sending}
          busyText={(finding && t.location.finding) || sending}
        >
          {t.location.share}
        </BigButton>
      </>
    );
  return (
    <div className="space-y-3 rounded-btn bg-canvas p-3">
      <p className="text-base leading-snug">{t.location.failed}</p>
      <Field id="driver-place" label={t.location.place} error={missing && t.location.missing}>
        <input
          id="driver-place"
          value={place}
          maxLength={80}
          autoComplete="off"
          aria-invalid={missing}
          aria-describedby={missing ? 'driver-place-err' : undefined}
          onChange={(e) => setPlace(e.target.value)}
          className={INPUT_CLASS}
        />
      </Field>
      {error}
      <BigButton onClick={sendPlace} disabled={!!chat.sending} busyText={sending}>
        {t.send}
      </BigButton>
    </div>
  );
}
