'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { useAssistantChat } from '@/hooks/useAssistantChat';
import { useAssistantAttachments } from '@/hooks/useAssistantAttachments';
import { useToast } from '@/components/ui/Toast';
import { Skeleton } from '@/components/ui/Card';
import { Composer } from '@/components/assistant/Composer';
import { ConversationList } from '@/components/assistant/ConversationList';
import { MessageBubble } from '@/components/assistant/MessageBubble';
import { ASSISTANT_STARTERS, CARRIER_ASSISTANT_STARTERS } from '@/constants/assistant.constants';
import type { AiAnswerData, AiInsight, AiInsightsData, AiQuestion } from '@/types/dashboard.types';
import { AiBubble, FiguresTable, InsightRow, Sparkle, TargetLink, TypingDots, updatedTime } from './AiInsightParts';

const CHIP_TONES = [
  'border-tone-progress/20 bg-tone-progress-bg/70 text-tone-progress',
  'border-tone-danger/20 bg-tone-danger-bg/70 text-tone-danger',
  'border-tone-action/20 bg-tone-action-bg/70 text-tone-action',
  'border-tone-billing/20 bg-tone-billing-bg/70 text-tone-billing',
];

/** An insight question and its answer. `at` = how many assistant messages came before it, to keep the order. */
type Msg =
  | { id: number; at: number; role: 'user'; text: string }
  | {
      id: number;
      at: number;
      role: 'answer';
      question: AiQuestion;
      state: 'loading' | 'done' | 'error';
      data?: AiAnswerData;
    };
type NewMsg = Msg extends infer M ? (M extends Msg ? Omit<M, 'id'> : never) : never;

const matches = (q: AiQuestion, text: string) => {
  const t = text.toLowerCase().replace(/[?.!]+$/, '');
  if (q.label.toLowerCase().replace(/[?.!]+$/, '') === t) return true;
  const words = t.split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.every((w) => q.label.toLowerCase().includes(w));
};

const noop = () => {};

/**
 * One AI page per desk, ChatGPT style: question chips on top, the conversation in the middle, the
 * composer at the bottom. The 4 chips (and text matching them) get the fixed AI insight answers; anything
 * else goes to the assistant, which can look things up and prepare actions the user confirms on a card.
 */
export function AiInsightsPage({
  heading,
  questions,
  askEndpoint,
  insightsEndpoint,
  targetHref,
  carrier = false,
}: {
  heading: string;
  questions: AiQuestion[];
  askEndpoint: string;
  insightsEndpoint: string;
  targetHref: Record<string, string>;
  carrier?: boolean;
}) {
  const chat = useAssistantChat();
  const attach = useAssistantAttachments();
  const toast = useToast();
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const [focusKey, setFocusKey] = useState(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const insightBusy = msgs.some((m) => m.role === 'answer' && m.state === 'loading');
  const busy = insightBusy || chat.streaming;
  const last = chat.messages[chat.messages.length - 1];

  useEffect(() => {
    if (msgs.length || chat.messages.length) endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [msgs, chat.messages.length, last?.content, chat.statusLine]);

  // Keep the typed text when a send fails, so it can be edited and resent.
  useEffect(() => {
    if (chat.failedText) setDraft((d) => (d.trim() === '' ? chat.failedText! : d));
  }, [chat.failedText]);

  const add = (m: NewMsg) => {
    const id = nextId.current++;
    setMsgs((list) => [...list, { ...m, id } as Msg]);
    return id;
  };
  const patch = (id: number, p: Partial<Extract<Msg, { role: 'answer' }>>) =>
    setMsgs((list) => list.map((m) => (m.id === id && m.role === 'answer' ? { ...m, ...p } : m)));

  const fetchAnswer = async (id: number, q: AiQuestion) => {
    patch(id, { state: 'loading', data: undefined });
    try {
      const data = await api<AiAnswerData>(askEndpoint, { method: 'POST', json: { questionId: q.id } });
      patch(id, { state: data.error || (data.enabled && !data.answer) ? 'error' : 'done', data });
    } catch (err) {
      patch(id, {
        state: 'error',
        data: {
          enabled: true,
          generatedAt: null,
          answer: null,
          error: err instanceof ApiError ? err.body.message : undefined,
        },
      });
    }
  };

  const ask = (q: AiQuestion) => {
    if (busy) return;
    setView('chat');
    const at = chat.messages.length;
    add({ role: 'user', at, text: q.label });
    const id = add({ role: 'answer', at, question: q, state: 'loading' });
    fetchAnswer(id, q);
  };

  const submit = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || busy || attach.uploading || attach.hasFailed) return;
      const files = attach.readyRefs.map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }));
      const pick = files.length ? undefined : questions.find((q) => matches(q, t));
      setDraft('');
      if (pick) return ask(pick);
      setView('chat');
      attach.clear();
      await chat.send(t, files);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, attach, chat, questions],
  );

  const startNew = () => {
    chat.newChat();
    attach.clear();
    setMsgs([]);
    setDraft('');
    setView('chat');
    setFocusKey((k) => k + 1);
  };

  const openConversation = async (id: string) => {
    if (await chat.openConversation(id)) {
      setMsgs([]);
      setDraft('');
      setView('chat');
      setFocusKey((k) => k + 1);
    } else toast({ tone: 'error', title: 'That chat could not be opened. Please try again.' });
  };

  const retry = () => {
    setDraft('');
    chat.retry();
  };

  const insightItem = (m: Msg) =>
    m.role === 'user' ? (
      <UserBubble key={`i${m.id}`}>{m.text}</UserBubble>
    ) : (
      <AnswerMessage key={`i${m.id}`} msg={m} targetHref={targetHref} onRetry={() => fetchAnswer(m.id, m.question)} />
    );

  // Insight messages and assistant messages, in the order they were asked.
  const timeline: ReactNode[] = [];
  for (let i = 0; i <= chat.messages.length; i++) {
    for (const m of msgs) if (m.at === i) timeline.push(insightItem(m));
    const c = chat.messages[i];
    if (c)
      timeline.push(
        <MessageBubble
          key={c.id}
          message={c}
          statusLine={chat.statusLine}
          canRetry={!chat.streaming && i === chat.messages.length - 1}
          onRetry={retry}
          onNavigate={noop}
          onActionPatch={chat.patchAction}
          onActionRefresh={() => void chat.refreshActions()}
        />,
      );
  }

  const starters = carrier ? CARRIER_ASSISTANT_STARTERS : ASSISTANT_STARTERS;
  const headBtn =
    'inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-semibold text-ink-soft hover:bg-white hover:text-brand-dark';

  return (
    <div className="relative -mx-4 -mb-28 -mt-6 flex min-h-[calc(100vh-66px)] flex-col bg-gradient-to-b from-[#EAF3F4] via-[#F5F8F8] to-[#EEF3F5] md:-mx-7 md:-mb-12 md:h-[calc(100vh-66px)] md:min-h-0">
      {/* Top: title, chat controls and the question chips */}
      <div className="border-b border-line/70 bg-white/50 px-4 py-3 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-[780px] flex-col items-center gap-2.5">
          <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2">
            <span />
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <Sparkle size={18} />
              {heading}
            </h1>
            <div className="flex justify-end gap-0.5">
              <button
                type="button"
                onClick={startNew}
                className={headBtn}
                data-testid="assistant-new-chat"
                title="New chat"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span className="hidden sm:inline">New chat</span>
                <span className="sr-only sm:hidden">New chat</span>
              </button>
              <button
                type="button"
                onClick={() => setView((v) => (v === 'history' ? 'chat' : 'history'))}
                aria-pressed={view === 'history'}
                className={`${headBtn} ${view === 'history' ? 'bg-white text-brand-dark' : ''}`}
                data-testid="assistant-history-toggle"
                title="Past chats"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
                </svg>
                <span className="hidden sm:inline">History</span>
                <span className="sr-only sm:hidden">History</span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap justify-center gap-1.5" role="list" aria-label="Questions you can ask">
            {questions.map((q, n) => (
              <button
                key={q.id}
                type="button"
                role="listitem"
                onClick={() => ask(q)}
                disabled={busy}
                className={`min-h-[30px] rounded-md border px-2.5 text-[12px] font-semibold transition hover:-translate-y-px hover:shadow-sm disabled:opacity-60 ${CHIP_TONES[n % CHIP_TONES.length]}`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Middle: the conversation, or past chats */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto flex w-full max-w-[780px] flex-col gap-4">
          {view === 'history' ? (
            <div className="rounded-2xl border border-line bg-white shadow-sm">
              <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">Past chats</p>
              <ConversationList
                conversations={chat.history}
                failed={chat.historyError}
                activeId={chat.conversationId}
                onLoad={chat.loadHistory}
                onOpen={openConversation}
              />
            </div>
          ) : (
            <>
              <InsightsMessage endpoint={insightsEndpoint} targetHref={targetHref}>
                <div className="mt-3 border-t border-line pt-2.5">
                  <p className="text-xs text-ink-muted">
                    {carrier
                      ? 'I can also look up shipments and quotes, and assign a truck, mark a shipment delivered or attach a POD once you confirm.'
                      : 'I can also look up shipments, approvals and quotes, and book a truck or award a quote once you confirm.'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {starters.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void submit(q)}
                        disabled={busy}
                        data-testid="assistant-starter"
                        className="min-h-[30px] rounded-full border border-line-strong bg-white px-3 text-[12px] font-medium hover:border-brand hover:bg-brand-tint disabled:opacity-60"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </InsightsMessage>
              <ul
                aria-live="polite"
                aria-label="Conversation"
                data-testid="assistant-messages"
                className="flex flex-col gap-4"
              >
                {timeline}
              </ul>
            </>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Bottom: the composer, always visible */}
      <div className="sticky bottom-16 border-t border-line/70 bg-white/70 px-4 pb-2.5 pt-3 backdrop-blur-sm md:bottom-0">
        <div className="mx-auto w-full max-w-[780px]">
          <Composer
            value={draft}
            onChange={setDraft}
            streaming={chat.streaming}
            busy={insightBusy}
            onSend={() => void submit(draft)}
            onStop={chat.stop}
            focusKey={focusKey}
            attachments={attach.items}
            attachProblems={attach.problems}
            onAttach={attach.add}
            onRemoveAttachment={attach.remove}
          />
          <p className="mt-1.5 text-center text-[11px] text-ink-muted">
            Answers use only your company&apos;s data. Nothing changes until you press Confirm.
          </p>
        </div>
      </div>
    </div>
  );
}

function UserBubble({ children }: { children: ReactNode }) {
  return (
    <li className="flex justify-end">
      <div className="max-w-[80%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white shadow-sm">
        {children}
      </div>
    </li>
  );
}

function AnswerMessage({
  msg,
  targetHref,
  onRetry,
}: {
  msg: Extract<Msg, { role: 'answer' }>;
  targetHref: Record<string, string>;
  onRetry: () => void;
}) {
  const a = msg.data?.answer;
  return (
    <li>
      <AiBubble>
        {msg.state === 'loading' && <TypingDots />}

        {msg.state === 'error' && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            I couldn&apos;t answer that right now.
            <button type="button" onClick={onRetry} className="font-semibold text-brand-dark hover:underline">
              Try again
            </button>
          </p>
        )}

        {msg.state === 'done' && msg.data && !msg.data.enabled && (
          <p className="text-sm text-ink-muted">AI answers are not switched on for this workspace.</p>
        )}

        {msg.state === 'done' && a && (
          <div className="flex flex-col gap-2.5">
            <p className="text-[15px] leading-relaxed">{a.answer}</p>
            {a.points.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {a.points.map((p, n) => (
                  <li key={n}>{p}</li>
                ))}
              </ul>
            )}
            {a.facts.length > 0 && (
              <details className="group rounded-lg bg-canvas px-3 py-2">
                <summary className="cursor-pointer text-[13px] font-semibold text-ink-soft">Figures used</summary>
                <div className="mt-1">
                  <FiguresTable facts={a.facts} />
                </div>
              </details>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TargetLink target={a.action.target} label={a.action.label} targetHref={targetHref} />
              <span className="rounded-full bg-tone-neutral-bg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-tone-neutral">
                AI-generated
              </span>
            </div>
          </div>
        )}
      </AiBubble>
    </li>
  );
}

/** The opening message: what needs attention, from the AI insights list, then what else can be asked. */
function InsightsMessage({
  endpoint,
  targetHref,
  children,
}: {
  endpoint: string;
  targetHref: Record<string, string>;
  children: ReactNode;
}) {
  const res = useApi<AiInsightsData>(endpoint);
  const [refreshing, setRefreshing] = useState(false);
  const d = res.data;

  const refresh = async () => {
    setRefreshing(true);
    try {
      res.setData(await api<AiInsightsData>(`${endpoint}?refresh=1`));
    } catch {
      res.reload();
    } finally {
      setRefreshing(false);
    }
  };

  const rows: AiInsight[] = d?.insights ?? [];
  const updated = updatedTime(d?.generatedAt);

  return (
    <AiBubble>
      <div className="mb-2 flex items-center gap-2">
        <p className="text-sm font-semibold">Here&apos;s what needs your attention</p>
        {updated && <span className="text-xs text-ink-muted">· updated {updated}</span>}
        <button
          type="button"
          onClick={refresh}
          disabled={res.loading || refreshing}
          aria-label="Refresh insights"
          title="Refresh"
          className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted hover:bg-canvas hover:text-brand-dark disabled:opacity-50"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={refreshing ? 'animate-spin' : ''}
          >
            <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
          </svg>
        </button>
      </div>

      {!d && res.loading && <Skeleton lines={3} />}
      {!d && res.error && <p className="text-sm text-ink-muted">AI insights are unavailable right now.</p>}
      {d && !d.enabled && <p className="text-sm text-ink-muted">AI insights are not switched on for this workspace.</p>}
      {d?.enabled && d.error && <p className="text-sm text-ink-muted">AI insights are unavailable right now.</p>}
      {d?.enabled && !d.error && rows.length === 0 && (
        <p className="text-sm font-semibold text-tone-success">Nothing needs attention right now.</p>
      )}
      {rows.length > 0 && (
        <ul className="-mx-2 flex flex-col">
          {rows.map((i) => (
            <InsightRow key={i.title} insight={i} targetHref={targetHref} />
          ))}
        </ul>
      )}
      {children}
    </AiBubble>
  );
}
