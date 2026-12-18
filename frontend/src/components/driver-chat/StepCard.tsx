'use client';

import { useState } from 'react';
import type { DriverCopy } from '@/constants/driver.copy';
import type { DriverChatState } from '@/hooks/useDriverChat';
import type { DriverAction, DriverLang } from '@/types/driver-chat.types';
import { istHourIso, whenText } from '@/utils/driver-chat.utils';
import { ArrivalPicker, arrivalReady, type Arrival } from './ArrivalPicker';
import { LocationButton } from './LocationButton';
import { PodCard } from './PodCard';
import { QuantityForm, quantityError, type Quantity } from './QuantityForm';
import { BigButton, NOW_HEADING, Problem } from './parts';

interface Props {
  step: DriverAction;
  chat: DriverChatState;
  lang: DriverLang;
  t: DriverCopy;
  onProblem: () => void;
}

/** What to do now: one question and one main button. Mounted afresh for each step, so nothing typed carries over. */
export function StepCard({ step, chat, lang, t, onProblem }: Props) {
  const view = chat.view!;
  const [arrival, setArrival] = useState<Arrival>({ day: '', hour: '' });
  const [quantity, setQuantity] = useState<Quantity>({ good: '', damaged: '', remarks: '' });
  const [checked, setChecked] = useState(false);

  const submit = () => {
    setChecked(true);
    if (step === 'DELIVERED') {
      if (quantityError(quantity, 'good', t) || quantityError(quantity, 'damaged', t)) return;
      const json = {
        goodQty: Number(quantity.good),
        damagedQty: Number(quantity.damaged),
        remarks: quantity.remarks.trim(),
      };
      return chat.send(step, '/delivered', { json });
    }
    if (view.needsEta && !arrivalReady(arrival)) return;
    const eta = view.needsEta ? { eta: istHourIso(arrival.day, Number(arrival.hour)) } : {};
    chat.send(step, '/events', { json: { type: step, ...eta } });
  };

  return (
    <>
      <h1 id="driver-now" tabIndex={-1} className={`${NOW_HEADING} text-xl`}>
        {t.ask[step]}
      </h1>
      {step === 'REACHED_DROP' && view.eta && (
        <p className="text-base text-ink-soft">
          {t.expected}: <strong className="text-ink">{whenText(view.eta, lang, t.eta)}</strong>
        </p>
      )}
      {step === 'POD' ? (
        <PodCard chat={chat} t={t} />
      ) : (
        <>
          {view.needsEta && (
            <ArrivalPicker
              value={arrival}
              onChange={setArrival}
              missing={checked && !arrivalReady(arrival)}
              lang={lang}
              t={t}
            />
          )}
          {step === 'DELIVERED' && <QuantityForm value={quantity} onChange={setQuantity} checked={checked} t={t} />}
          {chat.error?.type === step && <Problem>{t.errors[chat.error.kind]}</Problem>}
          <BigButton
            primary
            icon="check"
            onClick={submit}
            disabled={!!chat.sending}
            busyText={chat.sending === step && t.sending}
          >
            {t.button[step]}
          </BigButton>
        </>
      )}
      {step === 'REACHED_DROP' && view.canShareLocation && <LocationButton chat={chat} t={t} />}
      {view.canReportProblem && (
        <BigButton icon="alert" onClick={onProblem} disabled={!!chat.sending}>
          {t.problem.open}
        </BigButton>
      )}
    </>
  );
}
