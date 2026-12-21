'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { DOC_STATE_UI, EMPTY_TRUCK_FORM, TRUCK_DOC_FIELDS } from '@/constants/carrier.constants';
import type { DocPick, Truck, TruckForm } from '@/types/carrier.types';
import { previewDocState, truckNumberError, truckToForm } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Drawer } from '@/components/ui/Drawer';
import { TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import { FormError, useDrawerForm } from '@/hooks/useDrawerForm';
import { DocStatus } from '@/components/carrier/docs/DocStatus';
import { PapersUpload } from '@/components/carrier/docs/PapersUpload';
import { pickKeys, removeTruckDoc, uploadPicks, validatePicks, viewTruckDoc } from '@/utils/carrier-doc.utils';
import { useToast } from '@/components/ui/Toast';

/**
 * The one add / edit truck drawer: used by the fleet page and by the quick-add on the assign step.
 * `target` is a truck (edit), 'new' (add) or null (closed); `defaults` pre-fills a new truck.
 * `onSaved` runs after every successful save with the truck the server returned (when it returns one).
 */
export function TruckDrawer({
  target,
  defaults,
  canManage,
  onClose,
  onSaved,
}: {
  target: Truck | 'new' | null;
  defaults?: Partial<TruckForm>;
  canManage: boolean;
  onClose: () => void;
  onSaved: (truck?: Truck) => void;
}) {
  const { truckChipsFor } = useVehicleTypes();
  const d = useDrawerForm<Truck, TruckForm>(EMPTY_TRUCK_FORM, truckToForm);
  const toast = useToast();
  // Papers already on the server (by doc key) and files picked for a truck that is not saved yet.
  const [files, setFiles] = useState<Record<string, { fileName: string } | null>>({});
  const [picks, setPicks] = useState<DocPick[]>([]);
  const [pickError, setPickError] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (target) d.open(target, defaults);
    else d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  useEffect(() => {
    setPicks([]);
    setPickError('');
    setFiles(Object.fromEntries((d.current?.docs ?? []).map((x) => [x.key, x.file])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.editing]);

  const close = () => {
    d.close();
    onClose();
  };

  /** Existing truck: uploads the chosen files now. */
  const confirmPicks = async () => {
    const bad = validatePicks(picks);
    setPickError(bad);
    if (bad || !d.current) return;
    setUploading(true);
    const { done, failed } = await uploadPicks(d.current.id, picks);
    setUploading(false);
    setFiles((x) => ({ ...x, ...done }));
    setPicks([]);
    if (failed.length) toast({ tone: 'error', title: `These papers did not upload: ${failed.join(', ')}. Try again.` });
    else toast({ tone: 'success', title: 'Papers uploaded.' });
    onSaved();
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const bad = validatePicks(picks);
    setPickError(bad);
    if (bad) return;
    const f = d.form;
    const numberError = truckNumberError(f.number);
    if (numberError) {
      d.setErrors({ number: numberError });
      return;
    }
    // Ownership and usual driver are no longer asked for: new trucks are saved as own trucks, and an
    // existing truck keeps whatever it had. Capacity is typed in tonnes and sent in kg.
    const { usualDriverId: _ud, ownerName: _on, ownerPhone: _op, ...rest } = f;
    const tonnes = f.capacityKg.replace(/[,\s]/g, '');
    const body = {
      ...rest,
      ownership: f.ownership || 'OWN',
      capacityKg: tonnes === '' ? '' : String(Math.round(Number(tonnes) * 1000)),
      ...(d.isNew ? { ownerName: '', ownerPhone: '' } : {}),
    };
    // Papers picked before the truck existed are uploaded after it is saved, one by one.
    const queued = picks;
    const res = d.isNew
      ? await d.send<{ truck: Truck }>(
          '/carrier/trucks',
          'POST',
          body,
          `${f.number.toUpperCase()} added.`,
          queued.length > 0,
        )
      : await d.send<{ truck: Truck }>(`/carrier/trucks/${d.current!.id}`, 'PATCH', body, 'Truck saved.');
    if (res && !d.isNew && queued.length) {
      const { failed } = await uploadPicks(d.current!.id, queued);
      if (failed.length)
        toast({ tone: 'error', title: `Truck saved, but these papers did not upload: ${failed.join(', ')}.` });
    }
    if (res && d.isNew && queued.length) {
      const { failed } = await uploadPicks(res.truck.id, queued);
      if (failed.length)
        toast({
          tone: 'error',
          title: `Truck saved, but these papers did not upload: ${failed.join(', ')}. Open the truck and upload them again.`,
        });
      d.close();
    }
    if (res) {
      onSaved(res.truck);
      onClose();
    }
  };
  const toggleActive = async (t: Truck) => {
    const res = await d.send(
      `/carrier/trucks/${t.id}`,
      'PATCH',
      { isActive: !t.isActive },
      t.isActive ? `${t.number} deactivated.` : `${t.number} reactivated.`,
    );
    if (res) {
      onSaved();
      onClose();
    }
  };

  return (
    <Drawer
      open={d.editing !== null}
      title={d.isNew ? 'Add truck' : `Edit ${d.current?.number ?? ''}`}
      subtitle="A truck with any expired or missing document is blocked and can't be assigned."
      dirty={d.dirty}
      onClose={close}
      onSubmit={save}
      footer={
        <>
          <Button type="submit" loading={d.busy}>
            {d.isNew ? 'Save truck' : 'Save changes'}
          </Button>
          {d.current && (
            <Button
              variant={d.current.isActive ? 'danger' : 'secondary'}
              disabled={d.busy}
              onClick={() => toggleActive(d.current!)}
            >
              {d.current.isActive ? 'Deactivate' : 'Reactivate'}
            </Button>
          )}
        </>
      }
    >
      <FormError message={d.formError} />
      <TextField
        label="Truck number"
        required
        value={d.form.number}
        onChange={(e) => d.set('number', e.target.value.toUpperCase())}
        error={d.errors.number}
        placeholder="TN 09 BX 4471"
        help="As on the RC, e.g. TN 09 BX 4471 or 22 BH 1234 AA. Spaces and hyphens are fine."
        autoCapitalize="characters"
      />
      <ChoiceChips
        label="Truck type"
        required
        options={truckChipsFor(d.form.truckType)}
        value={d.form.truckType}
        onChange={(v) => d.set('truckType', v)}
        error={d.errors.truckType}
      />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Make and model"
          optional
          value={d.form.make}
          onChange={(e) => d.set('make', e.target.value)}
          error={d.errors.make}
          placeholder="e.g. Tata Signa 3518"
        />
        <TextField
          label="Capacity (tonnes)"
          optional
          inputMode="decimal"
          value={d.form.capacityKg}
          onChange={(e) => d.set('capacityKg', e.target.value.replace(/[^\d.]/g, ''))}
          error={d.errors.capacityKg ? 'Enter the capacity in tonnes, between 0.5 and 60.' : undefined}
          placeholder="e.g. 18"
          help="Checked against the cargo weight."
        />
      </div>

      <fieldset className="rounded-xl border border-line p-3.5">
        <legend className="px-1 text-[13px] font-semibold text-ink-soft">Documents</legend>
        <p className="mb-3 text-xs text-ink-muted">Enter the expiry dates and upload a photo or PDF of each paper.</p>
        <PapersUpload
          picks={picks}
          onChange={(p) => {
            setPicks(p);
            setPickError('');
          }}
          canEdit={canManage}
          busy={d.busy || uploading}
          error={pickError}
          onConfirm={d.isNew ? undefined : confirmPicks}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {TRUCK_DOC_FIELDS.map((doc) => {
            const st = previewDocState(d.form[doc.key]);
            return (
              <div key={doc.key}>
                <TextField
                  label={doc.label}
                  required
                  type="date"
                  value={d.form[doc.key]}
                  onChange={(e) => d.set(doc.key, e.target.value)}
                  error={d.errors[doc.key]}
                />
                {d.form[doc.key] && !d.errors[doc.key] && (
                  <div className="mt-1">
                    <Chip tone={DOC_STATE_UI[st].tone}>{DOC_STATE_UI[st].label}</Chip>
                  </div>
                )}
                <DocStatus
                  saved={files[doc.key] ?? null}
                  pendingName={picks.find((p) => pickKeys(p).includes(doc.key))?.file.name ?? null}
                  canEdit={canManage}
                  busy={d.busy || uploading}
                  onView={() => d.current && viewTruckDoc(d.current.id, doc.key)}
                  onRemove={async () => {
                    if (!d.current) return;
                    try {
                      await removeTruckDoc(d.current.id, doc.key);
                      setFiles((x) => ({ ...x, [doc.key]: null }));
                      onSaved();
                    } catch {
                      toast({ tone: 'error', title: 'The file could not be removed. Please try again.' });
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      </fieldset>
    </Drawer>
  );
}
