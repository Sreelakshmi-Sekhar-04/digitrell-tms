'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCanRun } from '@/hooks/useCanRun';
import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';

interface LinkStatus {
  canSend: boolean;
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
  lastOpenedAt: string | null;
}

/** The WhatsApp number: 91 and the last 10 digits, whatever way the phone was stored. Null when there are not 10 digits. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? `91${digits.slice(-10)}` : null;
}

/**
 * Send the driver a link to a trip chat. Only the link's hash is stored, so the link made in this visit is kept
 * here: Send and Copy then give the same link. After a reload it is unknown and every button makes a new one.
 */
export function DriverLinkCard({ load }: { load: LoadDetail }) {
  const canRun = useCanRun();
  const { user } = useAuth();
  const toast = useToast();
  const [s, setStatus] = useState<LinkStatus | null>(null);
  // Goes up when a link is made or cancelled here. A status asked for before that is out of date: ignore it.
  const changes = useRef(0);
  const reload = useCallback(async () => {
    const asked = changes.current;
    try {
      const now = await api<LinkStatus>(`/carrier/loads/${load.id}/driver-link`);
      if (asked === changes.current) setStatus(now);
    } catch {
      /* keep what is shown; the next check tries again */
    }
  }, [load.id]);
  const [link, setLinkState] = useState<{ url: string; expiresAt: string } | null>(null);
  const madeHere = useRef(link);
  const setLink = (l: { url: string; expiresAt: string } | null) => {
    madeHere.current = l;
    setLinkState(l);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shown, setShown] = useState<string | null>(null);

  // A link made here is live only while the status says active with the same end date. A status that
  // shows otherwise (cancelled, replaced by a colleague, ended by a driver swap) makes us forget it.
  useEffect(() => {
    const mine = madeHere.current;
    if (s && mine && !(s.active && s.expiresAt && Date.parse(s.expiresAt) === Date.parse(mine.expiresAt)))
      setLink(null);
  }, [s]);

  // Keep the state fresh (for "Opened"): when the window is back in view, and every 30 s while it is visible.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload();
    };
    reload();
    const timer = setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  if (!s || (!s.canSend && !s.active)) return null;

  const phone = whatsappNumber(load.execution?.driverPhone);
  const unknown = s.active && !link;

  /** The link to use: the one made in this visit if it is still live, else a new one (which ends the earlier). */
  const ensureLink = async (): Promise<string> => {
    const mine = madeHere.current;
    if (mine) {
      const now = await api<LinkStatus>(`/carrier/loads/${load.id}/driver-link`);
      if (now.active && now.expiresAt && Date.parse(now.expiresAt) === Date.parse(mine.expiresAt)) return mine.url;
      setLink(null);
    }
    const r = await api<{ path: string; expiresAt: string }>(`/carrier/loads/${load.id}/driver-link`, {
      method: 'POST',
      json: {},
    });
    changes.current++;
    const made = { url: window.location.origin + r.path, expiresAt: r.expiresAt };
    setLink(made);
    return made.url;
  };
  const fail = (err: unknown) =>
    setError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');

  const send = async () => {
    setError('');
    setShown(null);
    // Open the tab inside the click, then set its address: the browser would block a tab opened after the wait.
    const tab = phone ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null; // the page it goes to must not reach back into this tab
    setBusy(true);
    try {
      const url = await ensureLink();
      const route = load.pickup?.city ?? load.origin;
      const to = load.drop?.city ?? load.destination;
      const text = `${user?.companyName ?? 'Your transporter'}: shipment ${load.number}, ${route} to ${to}. Open this link to update your trip: ${url}`;
      if (tab) tab.location.href = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
      else {
        setShown(url);
        toast({
          tone: 'info',
          title: 'Your browser blocked WhatsApp.',
          text: 'Copy the link and send it to the driver.',
        });
      }
      reload();
    } catch (err) {
      tab?.close();
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    setError('');
    setShown(null);
    setBusy(true);
    try {
      const url = await ensureLink();
      try {
        await navigator.clipboard.writeText(url);
        toast({ tone: 'success', title: 'Link copied.' });
      } catch {
        setShown(url); // no clipboard here: show it to select
      }
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setError('');
    setBusy(true);
    try {
      await api(`/carrier/loads/${load.id}/driver-link`, { method: 'DELETE' });
      changes.current++;
      setLink(null);
      setShown(null);
      toast({ tone: 'success', title: 'Link cancelled.' });
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5" aria-label="Driver chat link">
      <h2 className="text-lg font-bold">Driver chat link</h2>
      {s.active ? (
        <p className="mt-1 text-sm text-ink-muted">
          Sent {dateTimeIST(s.createdAt!)} ·{' '}
          {s.lastOpenedAt ? `Opened ${dateTimeIST(s.lastOpenedAt)}` : 'Not opened yet'}
          {s.expiresAt ? ` · ends ${dateTimeIST(s.expiresAt)}` : ''}
        </p>
      ) : (
        <p className="mt-1 text-sm text-ink-muted">No active link</p>
      )}
      <p className="mt-1 text-sm text-ink-muted">The driver updates this trip from a phone. No app or login.</p>
      {canRun && (
        <div className="mt-3 flex flex-wrap gap-2">
          {phone && (
            <Button onClick={send} loading={busy}>
              {unknown ? 'Send a new link' : 'Send link to driver'}
            </Button>
          )}
          <Button variant={phone ? 'secondary' : 'primary'} onClick={copy} disabled={busy}>
            Copy link
          </Button>
          {s.active && (
            <Button variant="danger" onClick={cancel} disabled={busy}>
              Cancel link
            </Button>
          )}
        </div>
      )}
      {canRun && !phone && (
        <p className="mt-2 text-sm text-ink-muted">
          This driver has no usable mobile number. Copy the link and send it yourself.
        </p>
      )}
      {canRun && unknown && <p className="mt-2 text-sm text-ink-muted">Sending a new link ends the earlier one.</p>}
      {shown && (
        <input
          readOnly
          aria-label="Driver link"
          value={shown}
          onFocus={(e) => e.currentTarget.select()}
          className="mt-3 w-full rounded-btn border border-line-strong px-3 py-2 text-sm"
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-tone-danger">
          {error}
        </p>
      )}
    </Card>
  );
}
