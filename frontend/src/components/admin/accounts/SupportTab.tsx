'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { Tabs } from '@/components/ui/Tabs';
import { adminApi, errorText } from '@/utils/admin.utils';
import type { SupportActivityRow, SupportShipmentRow } from '@/types/admin.types';
import { useAdminAuth } from '../AdminAuth';
import { ReasonDialog } from '../ReasonDialog';

type View = 'shipments' | 'audit' | 'chats';
interface Chat {
  id: string;
  title: string | null;
  person: string;
  updatedAt: string;
  messages: number;
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Read-only support view of one company: shipments with a timeline, its activity log and the assistant chats. It opens only
 * after the staff member gives a reason; the reason goes with every read and each read is audited. No buttons that change anything.
 */
export function SupportTab({ companyId }: { companyId: string }) {
  const { staff } = useAdminAuth();
  const [reason, setReason] = useState<string | null>(null);
  const [asking, setAsking] = useState(true);
  const [view, setView] = useState<View>('shipments');
  const [detail, setDetail] = useState<{ kind: 'trip' | 'chat'; id: string } | null>(null);

  if (reason === null)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-ink-muted">A support view shows what this company itself sees, read-only. Every look is logged with your reason.</p>
        <Button onClick={() => setAsking(true)} data-testid="open-support">
          Open support view
        </Button>
        <ReasonDialog
          open={asking}
          title="Open a support view"
          intro="Why are you looking at this company? It is written to the audit log with your name."
          confirmLabel="Open"
          onClose={() => setAsking(false)}
          onConfirm={async (r) => {
            setReason(r);
            setAsking(false);
          }}
        />
      </div>
    );

  return (
    <div className="flex flex-col gap-4" data-testid="support-view">
      <p role="status" className="rounded-btn bg-tone-neutral-bg p-3 text-sm" data-testid="support-banner">
        <b>Read-only support view</b> — opened by {staff?.name ?? 'staff'}, reason: {reason}
      </p>
      <Tabs
        label="Support view"
        value={view}
        onChange={(v) => {
          setView(v);
          setDetail(null);
        }}
        tabs={[
          { id: 'shipments', label: 'Shipments' },
          { id: 'audit', label: 'Activity log' },
          { id: 'chats', label: 'Assistant chats' },
        ]}
      />
      {view === 'shipments' && !detail && <Shipments companyId={companyId} reason={reason} open={(id) => setDetail({ kind: 'trip', id })} />}
      {view === 'shipments' && detail && <Timeline companyId={companyId} reason={reason} id={detail.id} back={() => setDetail(null)} />}
      {view === 'audit' && <Audit companyId={companyId} reason={reason} />}
      {view === 'chats' && !detail && <Chats companyId={companyId} reason={reason} open={(id) => setDetail({ kind: 'chat', id })} />}
      {view === 'chats' && detail && <Conversation companyId={companyId} reason={reason} id={detail.id} back={() => setDetail(null)} />}
    </div>
  );
}

/** One audited read; shows the server's message when it fails. */
function useSupportRead<T>(path: string, reason: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setData(null);
    setError('');
    try {
      setData(await adminApi<T>(`${path}${path.includes('?') ? '&' : '?'}reason=${encodeURIComponent(reason)}`));
    } catch (e) {
      setError(errorText(e));
    }
  }, [path, reason]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error };
}

function State({ error, loading }: { error: string; loading: boolean }) {
  if (error)
    return (
      <p role="alert" className="text-sm font-semibold text-tone-danger">
        {error}
      </p>
    );
  return loading ? <Skeleton lines={4} /> : null;
}

function Shipments({ companyId, reason, open }: { companyId: string; reason: string; open: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useSupportRead<{ shipments: SupportShipmentRow[]; total: number; pageSize: number }>(`/support/${companyId}/shipments?page=${page}${q ? `&q=${encodeURIComponent(q)}` : ''}`, reason);
  return (
    <div className="flex flex-col gap-3">
      <input aria-label="Search shipments" placeholder="Search number, city or material" value={q} onChange={(e) => (setPage(1), setQ(e.target.value))} className="w-full max-w-sm rounded-btn border border-line-strong px-3 py-2 text-sm" />
      <State error={error} loading={!data} />
      {data && data.shipments.length === 0 && <EmptyState title="No shipments">This company has none yet.</EmptyState>}
      {data && data.shipments.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="support-shipments">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                {['Shipment', 'Route', 'Material', 'With', 'Status', ''].map((h) => (
                  <th key={h} className="px-3 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.shipments.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0" data-testid="support-shipment-row">
                  <td className="px-3 py-2.5 font-semibold">{s.number}</td>
                  <td className="px-3 py-2.5">{[s.origin, s.destination].filter(Boolean).join(' → ') || '—'}</td>
                  <td className="px-3 py-2.5">{s.material ?? '—'}</td>
                  <td className="px-3 py-2.5">{s.counterparty ?? '—'}</td>
                  <td className="px-3 py-2.5">
                    <Chip tone="neutral">{s.status.replace(/_/g, ' ').toLowerCase()}</Chip>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant="secondary" onClick={() => open(s.id)} data-testid="support-open-shipment">
                      Timeline
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > data.pageSize && (
        <div className="flex items-center gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {page} of {Math.ceil(data.total / data.pageSize)}
          </span>
          <Button size="sm" variant="secondary" disabled={page >= Math.ceil(data.total / data.pageSize)} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

function Timeline({ companyId, reason, id, back }: { companyId: string; reason: string; id: string; back: () => void }) {
  const { data, error } = useSupportRead<{ shipment: SupportShipmentRow; timeline: { at: string; actor?: string; text: string }[] }>(`/support/${companyId}/shipments/${id}`, reason);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button size="sm" variant="secondary" onClick={back}>
          Back to shipments
        </Button>
      </div>
      <State error={error} loading={!data} />
      {data && (
        <>
          <h3 className="text-base font-bold" data-testid="support-shipment-title">
            {data.shipment.number} · {[data.shipment.origin, data.shipment.destination].filter(Boolean).join(' → ')}
          </h3>
          {data.timeline.length === 0 ? (
            <p className="text-sm text-ink-muted">Nothing on the timeline yet.</p>
          ) : (
            <ol className="flex flex-col gap-2" data-testid="support-timeline">
              {data.timeline.map((t, i) => (
                <li key={i} className="rounded-btn border border-line p-3 text-sm">
                  <span className="text-xs text-ink-muted">
                    {when(t.at)}
                    {t.actor ? ` · ${t.actor}` : ''}
                  </span>
                  <div>{t.text}</div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

function Audit({ companyId, reason }: { companyId: string; reason: string }) {
  const [page, setPage] = useState(1);
  const { data, error } = useSupportRead<{ entries: SupportActivityRow[]; total: number; pageSize: number }>(`/support/${companyId}/audit?days=30&page=${page}`, reason);
  return (
    <div className="flex flex-col gap-3">
      <State error={error} loading={!data} />
      {data && data.entries.length === 0 && <EmptyState title="No activity in the last 30 days">Nothing to show.</EmptyState>}
      {data && data.entries.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="support-audit">
          {data.entries.map((e) => (
            <li key={e.id} className="rounded-btn border border-line p-3 text-sm">
              <span className="text-xs text-ink-muted">
                {when(e.at)} · {e.who}
                {e.record ? ` · ${e.record}` : ''}
              </span>
              <div>{e.text}</div>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.pageSize && (
        <div className="flex items-center gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button size="sm" variant="secondary" disabled={page >= Math.ceil(data.total / data.pageSize)} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

function Chats({ companyId, reason, open }: { companyId: string; reason: string; open: (id: string) => void }) {
  const { data, error } = useSupportRead<{ conversations: Chat[] }>(`/support/${companyId}/chats`, reason);
  return (
    <div className="flex flex-col gap-3">
      <State error={error} loading={!data} />
      {data && data.conversations.length === 0 && <EmptyState title="No chats">Nobody here has used the assistant yet.</EmptyState>}
      {data && data.conversations.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="support-chats">
          {data.conversations.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 rounded-btn border border-line p-3 text-sm">
              <span>
                <b>{c.title ?? 'Conversation'}</b> · {c.person} · {c.messages} messages · {when(c.updatedAt)}
              </span>
              <Button size="sm" variant="secondary" onClick={() => open(c.id)}>
                Read
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Conversation({ companyId, reason, id, back }: { companyId: string; reason: string; id: string; back: () => void }) {
  const { data, error } = useSupportRead<{ conversation: { title: string | null; person: string }; messages: { id: string; role: string; content: string; createdAt: string }[] }>(`/support/${companyId}/chats/${id}`, reason);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button size="sm" variant="secondary" onClick={back}>
          Back to chats
        </Button>
      </div>
      <State error={error} loading={!data} />
      {data && (
        <ol className="flex flex-col gap-2">
          {data.messages.map((m) => (
            <li key={m.id} className="rounded-btn border border-line p-3 text-sm">
              <span className="text-xs text-ink-muted">
                {m.role === 'user' ? data.conversation.person : 'Assistant'} · {when(m.createdAt)}
              </span>
              <div className="whitespace-pre-wrap">{m.content}</div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
