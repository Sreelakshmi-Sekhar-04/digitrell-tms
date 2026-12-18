'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DRIVER_COPY, DRIVER_LANG_NAMES } from '@/constants/driver.copy';
import { useDriverChat } from '@/hooks/useDriverChat';
import type { DriverEventType, DriverLang } from '@/types/driver-chat.types';
import { DRIVER_LANGS, asDriverLang, fillCopy, saveLang, savedLang, whenText } from '@/utils/driver-chat.utils';
import { ProblemCard } from './ProblemCard';
import { StepCard } from './StepCard';
import { TripCard } from './TripCard';
import { BigButton, Icon, NOW_HEADING, Problem } from './parts';

/** The chat a driver opens from a link: the trip, what is already sent, and the one thing to do now. */
export function DriverChat({ token }: { token: string }) {
  const chat = useDriverChat(token);
  const { view, phase } = chat;

  // The language picked on this phone, else the driver's, else the phone's own.
  const [picked, setPicked] = useState<DriverLang | null>(null);
  const [phoneLang, setPhoneLang] = useState<DriverLang>('en');
  const [ready, setReady] = useState(false); // after mount, so the first render matches the server's
  useEffect(() => {
    setPicked(savedLang(token));
    setPhoneLang(asDriverLang(navigator.language.slice(0, 2)) ?? 'en');
    setReady(true);
  }, [token]);
  const lang = picked ?? asDriverLang(view?.language) ?? phoneLang;
  const t = DRIVER_COPY[lang];
  useEffect(() => {
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = 'en';
    };
  }, [lang]);
  const pick = (l: DriverLang) => {
    setPicked(l);
    saveLang(token, l);
  };

  // The problem form stays open until a problem reported after it opened shows in the list.
  const problems = view?.timeline.filter((e) => e.type.startsWith('PROBLEM_')).length ?? 0;
  const [problemSince, setProblemSince] = useState<number | null>(null);
  const problemOpen = !!view?.canReportProblem && problemSince === problems;

  // Keep the newest card in view, as a chat does, and move focus there when the tapped button is gone.
  const last = useRef<HTMLElement>(null);
  const seen = useRef(false);
  const step = view?.step;
  const entries = view?.timeline.length ?? 0;
  useEffect(() => {
    if (!step) return;
    const first = !seen.current;
    seen.current = true;
    if (first && entries === 0) return; // a new trip starts at the top, with the address
    if (!first && (!document.activeElement || document.activeElement === document.body))
      document.getElementById('driver-now')?.focus({ preventScroll: true });
    last.current?.scrollIntoView({ block: 'nearest' });
  }, [step, entries, problemOpen]);

  const carrier = view?.carrierName ?? t.transporter;

  return (
    <div lang={lang} className="min-h-screen bg-brand-tint text-ink">
      <header className="sticky top-0 z-20 bg-brand-dark text-white">
        <div className="mx-auto flex max-w-lg items-center gap-3 px-4 py-2">
          <Icon name="truck" size={30} />
          <div className="min-w-0 flex-1 leading-tight [overflow-wrap:anywhere]">
            {ready && (
              <>
                <p className="line-clamp-2 text-lg font-bold leading-tight">{view?.carrierName ?? t.title}</p>
                {view?.carrierName && <p className="text-sm leading-tight text-white/90">{t.title}</p>}
              </>
            )}
          </div>
          <select
            aria-label={t.language}
            value={lang}
            onChange={(e) => pick(e.target.value as DriverLang)}
            className="min-h-[48px] w-[112px] shrink-0 rounded-btn border-2 border-white bg-white px-2 text-base font-bold text-ink focus-visible:outline-white"
          >
            {DRIVER_LANGS.map((l) => (
              <option key={l} value={l} lang={l}>
                {DRIVER_LANG_NAMES[l]}
              </option>
            ))}
          </select>
        </div>
      </header>

      <main className="mx-auto flex max-w-lg flex-col gap-3 px-3 pb-8 pt-3">
        {phase === 'loading' && ready && (
          <p role="status" className="py-10 text-center text-lg font-bold">
            {t.loading}
          </p>
        )}
        {phase === 'failed' && (
          <Incoming>
            <Problem>{t.errors[chat.loadError]}</Problem>
            <BigButton primary onClick={chat.retryLoad}>
              {t.retry}
            </BigButton>
          </Incoming>
        )}
        {phase === 'ended' && <Message icon="alert" title={t.ended} />}
        {phase === 'ready' && view?.step === 'DONE' && <Message icon="check" title={t.done} note={t.doneNote} />}

        {phase === 'ready' && view && view.step !== 'DONE' && (
          <>
            <TripCard view={view} token={token} t={t} />
            <p className="rounded-btn bg-tone-action-bg px-3.5 py-2.5 text-[15px] leading-snug text-ink">
              {fillCopy(t.privacy, { carrier })}
            </p>
            {entries > 0 && (
              <ol className="flex flex-col items-end gap-2">
                {view.timeline.map((e, i) => {
                  const text = t.sent[e.type as DriverEventType];
                  return (
                    text && (
                      <li
                        key={`${e.type}-${e.at}-${i}`}
                        className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-dark px-4 py-2 text-white [overflow-wrap:anywhere]"
                      >
                        <p className="text-lg font-bold leading-snug">{text}</p>
                        {e.type === 'LOCATION' && e.location && (
                          <p className="text-base leading-snug tabular">{e.location}</p>
                        )}
                        <p className="flex items-center justify-end gap-1 text-sm tabular">
                          {whenText(e.at, lang, t.eta)} <Icon name="check" size={16} />
                        </p>
                      </li>
                    )
                  );
                })}
              </ol>
            )}
            <section
              ref={last}
              aria-labelledby="driver-now"
              className="scroll-mb-4 scroll-mt-20 rounded-2xl rounded-tl-md border-2 border-brand bg-white p-4"
            >
              <div className="flex flex-col gap-3">
                {view.step === 'WAIT' ? (
                  <h1
                    id="driver-now"
                    tabIndex={-1}
                    role="status"
                    className={`${NOW_HEADING} flex items-start gap-3 text-xl`}
                  >
                    <Icon name="clock" size={30} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{fillCopy(t.wait, { carrier })}</span>
                  </h1>
                ) : problemOpen ? (
                  <ProblemCard chat={chat} t={t} onBack={() => setProblemSince(null)} />
                ) : (
                  <StepCard
                    key={view.step}
                    step={view.step}
                    chat={chat}
                    lang={lang}
                    t={t}
                    onProblem={() => setProblemSince(problems)}
                  />
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

const Incoming = ({ children }: { children: ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-2xl rounded-tl-md border-2 border-brand bg-white p-4">
    {children}
  </section>
);

/** The page when there is nothing left to do: finished, or the link has ended. No trip details. */
const Message = ({ icon, title, note }: { icon: 'check' | 'alert'; title: string; note?: string }) => (
  <section className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-line-strong bg-white px-5 py-8 text-center">
    <span
      className={`flex h-20 w-20 items-center justify-center rounded-full ${icon === 'check' ? 'bg-tone-success-bg text-tone-success' : 'bg-tone-action-bg text-tone-action'}`}
    >
      <Icon name={icon} size={44} />
    </span>
    <h1 role="status" className="font-sans text-2xl font-bold leading-snug tracking-normal [overflow-wrap:anywhere]">
      {title}
    </h1>
    {note && <p className="text-lg text-ink-soft">{note}</p>}
  </section>
);
