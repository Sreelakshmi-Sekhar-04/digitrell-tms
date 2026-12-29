'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { FiguresTable, Sparkle, TargetLink } from '@/components/dashboard/AiInsightParts';
import type { AiAnswerData, AiQuestion } from '@/types/dashboard.types';
import type { InsightFeed, InsightItem } from '@/types/intelligence.types';
import { Segmented } from './IntelligenceParts';
import { CATEGORY_LABEL, HistoryTable, InsightCard, when } from './InsightFeedParts';

type SevFilter = 'all' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'good';
export type HistFilter = 'all' | 'NEW' | 'RECURRING' | 'ACKNOWLEDGED' | 'RESOLVED';
type Tab = 'open' | 'history' | 'reports';

const SEV_FILTERS: { id: SevFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'CRITICAL', label: 'Critical' },
  { id: 'HIGH', label: 'High' },
  { id: 'MEDIUM', label: 'Medium' },
  { id: 'LOW', label: 'Low' },
  { id: 'good', label: 'Good news' },
];

const HIST_FILTERS: { id: HistFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'NEW', label: 'New' },
  { id: 'RECURRING', label: 'Recurring' },
  { id: 'ACKNOWLEDGED', label: 'Acknowledged' },
  { id: 'RESOLVED', label: 'Resolved' },
];

const matchesSeverity = (i: InsightItem, f: SevFilter) =>
  f === 'all' ? true : f === 'good' ? i.positive : !i.positive && i.severity === f;

/**
 * "View all insights": every open insight with filters, the history of past ones, and the 4 AI reports.
 * The main page only shows the top 3; nothing was removed, it moved here.
 */
export function AllInsights({
  feed,
  history,
  hist,
  onHist,
  questions,
  apiBase,
  targetHref,
  busyId,
  onAcknowledge,
  onView,
}: {
  feed: { data: InsightFeed | null; loading: boolean; error: string | null; reload: () => void };
  history: { data: { insights: InsightItem[] } | null; loading: boolean; error: string | null };
  hist: HistFilter;
  onHist: (f: HistFilter) => void;
  questions: AiQuestion[];
  apiBase: string;
  targetHref: Record<string, string>;
  busyId: string | null;
  onAcknowledge: (id: string) => void;
  onView: (i: InsightItem) => void;
}) {
  const [tab, setTab] = useState<Tab>('open');
  const [sev, setSev] = useState<SevFilter>('all');
  const [category, setCategory] = useState('all');

  const open = feed.data?.insights ?? [];
  const categories = [...new Set(open.map((i) => i.category))];
  const shown = open.filter((i) => matchesSeverity(i, sev) && (category === 'all' || i.category === category));
  const count = (f: SevFilter) => open.filter((i) => matchesSeverity(i, f)).length;

  return (
    <Card className="overflow-hidden">
      <Tabs
        label="Insights views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'open', label: 'Open insights', count: open.length },
          { id: 'history', label: 'History' },
          { id: 'reports', label: 'Reports' },
        ]}
      />
      <div className="p-4" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'open' && (
          <div className="flex flex-col gap-3">
            {open.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div role="group" aria-label="Filter by severity" className="flex flex-wrap gap-1.5">
                  {SEV_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={sev === f.id}
                      onClick={() => setSev(f.id)}
                      className={`relative h-9 rounded-full border px-3 text-xs after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] font-semibold ${
                        sev === f.id
                          ? 'border-brand bg-brand text-white'
                          : 'border-line-strong bg-surface text-ink-soft hover:border-brand'
                      }`}
                    >
                      {f.label} <span className={sev === f.id ? 'text-white/80' : 'text-ink-muted'}>{count(f.id)}</span>
                    </button>
                  ))}
                </div>
                {categories.length > 1 && (
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                    Category
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="h-9 rounded-btn border border-line-strong bg-surface px-2 text-sm font-semibold text-ink"
                    >
                      <option value="all">All categories</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABEL[c] ?? c}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {!feed.data && feed.loading && <Skeleton lines={4} />}
            {!feed.data && feed.error && (
              <p className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted">
                Insights could not be loaded.
                <Button size="sm" variant="secondary" onClick={feed.reload}>
                  Try again
                </Button>
              </p>
            )}
            {feed.data && open.length === 0 && (
              <p className="text-sm">
                <span className="font-semibold text-tone-success">All clear.</span>{' '}
                <span className="text-ink-muted">No open issues were found in your data right now.</span>
              </p>
            )}
            {open.length > 0 && shown.length === 0 && (
              <p className="text-sm text-ink-muted">No insights match these filters.</p>
            )}
            {shown.length > 0 && (
              <ul className="m-0 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
                {shown.map((i) => (
                  <InsightCard
                    key={i.id}
                    item={i}
                    targetHref={targetHref}
                    onAcknowledge={onAcknowledge}
                    onView={onView}
                    busy={busyId === i.id}
                  />
                ))}
              </ul>
            )}
            {feed.data && !feed.data.enabled && open.length > 0 && (
              <p className="text-xs text-ink-muted">
                AI wording is off for this workspace, so standard wording is shown.
              </p>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-muted">
              Every insight found so far, with when it was first seen, updated and resolved.
            </p>
            <div>
              <Segmented label="Filter history" value={hist} options={HIST_FILTERS} onChange={onHist} />
            </div>
            {!history.data && history.loading && <Skeleton lines={3} />}
            {!history.data && history.error && <p className="text-sm text-ink-muted">History could not be loaded.</p>}
            {history.data && history.data.insights.length === 0 && (
              <p className="py-2 text-sm text-ink-muted">Nothing here yet.</p>
            )}
            {history.data && history.data.insights.length > 0 && (
              <HistoryTable items={history.data.insights} onAcknowledge={onAcknowledge} busyId={busyId} />
            )}
          </div>
        )}

        <div hidden={tab !== 'reports'}>
          <ReportsPane questions={questions} endpoint={`${apiBase}/ask`} targetHref={targetHref} />
        </div>
      </div>
    </Card>
  );
}

type ReportState = { status: 'idle' | 'loading' | 'done' | 'error'; data: AiAnswerData | null };
const IDLE: ReportState = { status: 'idle', data: null };

const ENUM_WORDS = new Set(['PAYMENT', 'AWARD', 'CLAIM', 'EXCEPTION']);
const titleCase = (w: string) => w.charAt(0) + w.slice(1).toLowerCase();

/** "Approvals waiting (PAYMENT)" becomes "Payment approvals waiting". */
export function humanizeLabel(label: string): string {
  const m = label.match(/^(.*?)\s*\(([A-Z_ ]+)\)\s*$/);
  let out = label;
  if (m) {
    const kind = m[2].split(/[_ ]+/).map(titleCase).join(' ');
    const base = m[1].trim();
    out = `${kind} ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
  }
  return out.replace(/\b[A-Z]{3,}\b/g, (w) => (ENUM_WORDS.has(w) ? titleCase(w) : w));
}

/** Master-detail reports: list of reports on the left, the selected one on the right. State is kept per report. */
function ReportsPane({
  questions,
  endpoint,
  targetHref,
}: {
  questions: AiQuestion[];
  endpoint: string;
  targetHref: Record<string, string>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, ReportState>>({});
  const activeId = selected ?? questions[0]?.id;
  const active = questions.find((q) => q.id === activeId);
  const stateOf = (id: string) => states[id] ?? IDLE;
  const patch = (id: string, s: ReportState) => setStates((prev) => ({ ...prev, [id]: s }));

  const run = async (id: string) => {
    patch(id, { status: 'loading', data: stateOf(id).data });
    try {
      const out = await api<AiAnswerData>(endpoint, { method: 'POST', json: { questionId: id } });
      patch(id, { status: out.error || (out.enabled && !out.answer) ? 'error' : 'done', data: out });
    } catch (err) {
      patch(id, {
        status: 'error',
        data: {
          enabled: true,
          generatedAt: null,
          answer: null,
          error: err instanceof ApiError ? err.body.message : undefined,
        },
      });
    }
  };

  if (!active) return <p className="text-sm text-ink-muted">No reports are available.</p>;
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-4">
      <nav aria-label="Reports" className="-mx-1 overflow-x-auto px-1 lg:mx-0 lg:w-[260px] lg:shrink-0 lg:overflow-visible lg:px-0">
        <ul className="m-0 flex list-none gap-2 p-0 lg:flex-col lg:gap-1">
          {questions.map((q) => {
            const s = stateOf(q.id);
            const on = q.id === active.id;
            const at = s.data?.generatedAt;
            return (
              <li key={q.id} className="shrink-0 lg:shrink">
                <button
                  type="button"
                  aria-current={on ? 'true' : undefined}
                  onClick={() => setSelected(q.id)}
                  className={`flex min-h-[36px] touch:min-h-[44px] w-full items-center gap-2.5 rounded-btn border-l-4 px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${
                    on ? 'border-brand bg-brand-tint' : 'border-transparent hover:bg-canvas'
                  }`}
                >
                  <Sparkle size={16} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-tight">{q.label}</span>
                    <span className="block text-xs text-ink-muted">
                      {at ? `Generated ${when(at)}` : 'Not generated'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-w-0 flex-1">
        <ReportDetail
          key={active.id}
          question={active}
          state={stateOf(active.id)}
          onRun={() => run(active.id)}
          targetHref={targetHref}
        />
      </div>
    </div>
  );
}

/** The selected report: header, then empty, loading, error or the finished report. */
function ReportDetail({
  question: q,
  state,
  onRun,
  targetHref,
}: {
  question: AiQuestion;
  state: ReportState;
  onRun: () => void;
  targetHref: Record<string, string>;
}) {
  const { status, data } = state;
  const a = data?.answer;
  const tiles = a?.facts.slice(0, 8) ?? [];
  const rest = a?.facts.slice(8) ?? [];
  const idle = status === 'idle';
  return (
    <section aria-label={q.label} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h3 className="text-lg font-semibold">{q.label}</h3>
          {data?.generatedAt && <p className="text-xs text-ink-muted">Generated {when(data.generatedAt)}</p>}
        </div>
        {!(idle && !data) && (
          <Button size="sm" variant="secondary" onClick={onRun} loading={status === 'loading'}>
            Refresh
          </Button>
        )}
        {idle && !data && (
          <Button size="sm" onClick={onRun}>
            Generate
          </Button>
        )}
      </div>

      {idle && (
        <div className="flex flex-col items-center gap-3 rounded-btn bg-canvas px-4 py-10 text-center">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-tint">
            <Sparkle size={20} />
          </span>
          <p className="max-w-[44ch] text-sm text-ink-muted">
            Write the {q.label} report: the key figures, a short summary and the points that need attention.
          </p>
          <Button onClick={onRun}>Generate</Button>
        </div>
      )}
      {status === 'loading' && <Skeleton lines={5} />}
      {status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-btn bg-canvas px-4 py-3">
          <p className="text-sm text-ink-muted">{data?.error ?? "Couldn't write this report right now. Try again."}</p>
          <Button size="sm" variant="secondary" onClick={onRun}>
            Try again
          </Button>
        </div>
      )}
      {status === 'done' && data && !data.enabled && (
        <p className="text-sm text-ink-muted">AI reports are not switched on for this workspace.</p>
      )}
      {status === 'done' && a && (
        <>
          {tiles.length > 0 && (
            <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
              {tiles.map((t, n) => (
                <div key={n} className="rounded-btn border border-line-faint bg-canvas px-3 py-2.5">
                  <div className="text-xs leading-snug text-ink-muted">{humanizeLabel(t.label)}</div>
                  <div className="tabular mt-0.5 break-words text-lg font-bold">{t.value}</div>
                </div>
              ))}
            </div>
          )}
          <div className="max-w-[70ch]">
            <h4 className="text-sm font-semibold">Summary</h4>
            <p className="mt-1 text-sm leading-relaxed">{a.answer}</p>
          </div>
          {a.points.length > 0 && (
            <div className="max-w-[70ch]">
              <h4 className="text-sm font-semibold">Key points</h4>
              <ul className="mt-1 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-soft">
                {a.points.map((p, n) => (
                  <li key={n}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {rest.length > 0 && (
            <details className="rounded-btn bg-canvas px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold text-ink-soft">More figures</summary>
              <div className="mt-1">
                <FiguresTable facts={rest} />
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <TargetLink target={a.action.target} label={a.action.label} targetHref={targetHref} />
            <span className="text-xs text-ink-muted">Written by AI from DigitRell figures</span>
          </div>
        </>
      )}
    </section>
  );
}
