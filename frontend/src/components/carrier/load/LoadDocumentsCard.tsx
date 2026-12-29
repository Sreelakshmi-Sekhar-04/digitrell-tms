import { dateShort } from '@/utils/date.utils';
import { openCarrierLr, openCarrierPodPhoto } from '@/utils/document.utils';
import { LOAD_DOC_LABELS } from '@/constants/carrier.constants';
import type { LoadDetail } from '@/types/carrier.types';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';

/** The LR, e-way bill, POD and invoice documents of a load, with view links. */
export function LoadDocumentsCard({ load: l }: { load: LoadDetail }) {
  const x = l.execution;
  return (
    <Card className="px-4 py-3">
      <h2 className="mb-2 text-base font-semibold">Documents</h2>
      {x && x.documents.length ? (
        <ul className="flex flex-col gap-2 text-sm">
          {x.documents.map((d, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {LOAD_DOC_LABELS[d.kind] ?? d.kind} {d.number}
                {d.kind === 'LR' && !d.isVoid && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={() => openCarrierLr(l.id)}
                      className="font-medium text-brand-dark underline underline-offset-2 touch:min-h-[44px]"
                    >
                      View / print LR
                    </button>
                  </>
                )}
                {d.kind === 'POD' && d.fileUrl === 'stored:pod-photo' && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={() => openCarrierPodPhoto(l.id)}
                      className="font-medium text-brand-dark underline underline-offset-2 touch:min-h-[44px]"
                    >
                      View
                    </button>
                  </>
                )}
                {d.isVoid && d.voidReason && <span className="block text-xs text-ink-muted">Void: {d.voidReason}</span>}
              </span>
              <Chip tone={d.isVoid ? 'neutral' : 'success'}>
                {d.isVoid ? 'Void' : d.validUntil ? `Valid to ${dateShort(d.validUntil)}` : 'Issued'}
              </Chip>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">You issue the LR after you assign a truck and driver.</p>
      )}
    </Card>
  );
}
