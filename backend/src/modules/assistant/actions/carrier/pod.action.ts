import { badRequest } from '../../../../errors/http-error';
import { checkPod, uploadPodTx } from '../../../carrier/execution/on-road.service';
import type { ActionDefinition, AttachmentRef, ToolContext } from '../../assistant.types';
import { consumeAttachment, readAttachment, waitingAttachments } from '../../attachments';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  actorOf,
  loadByNumber,
  loadLines,
  needRole,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
} from './carrier.shared';

const owner = (ctx: ToolContext) => ({ userId: ctx.user.id, companyId: ctx.companyId });

/** The file the user means: by name or 1-based position among this message's files (or the ones still waiting). */
function pickAttachment(ctx: ToolContext, ref: string): AttachmentRef {
  const files = ctx.attachments?.length ? ctx.attachments : waitingAttachments(owner(ctx));
  if (!files.length)
    throw badRequest('There is no attached photo. Ask the user to attach the POD photo or PDF to a message.');
  if (!ref) {
    if (files.length === 1) return files[0];
    throw badRequest(
      `Several files are attached (${files.map((f, i) => `${i + 1}. ${f.name}`).join(', ')}); ask which one.`,
    );
  }
  const byPosition = /^\d+$/.test(ref) ? files[Number(ref) - 1] : undefined;
  const byName = files.filter((f) => f.name.toLowerCase().includes(ref.toLowerCase()));
  const hit = byPosition ?? (byName.length === 1 ? byName[0] : undefined);
  if (!hit)
    throw badRequest(
      `No attached file matches "${ref}". Files: ${files.map((f, i) => `${i + 1}. ${f.name}`).join(', ')}.`,
    );
  return hit;
}

/**
 * Upload the signed POD (carrier spec step 17): the LR number as printed on the signed copy, plus the photo the
 * user attached to the chat. The LR number is compared with the issued LR exactly as on the screen; a mismatch
 * sends the POD to the shipper for review instead of accepting it by rule.
 */
export const uploadPodAction: ActionDefinition = {
  kind: 'UPLOAD_POD',
  title: 'Upload POD',
  confirmLabel: 'Upload POD',
  tool: {
    name: 'prepare_upload_pod',
    label: 'Preparing the POD',
    description:
      'Prepare uploading the signed POD for a delivered shipment, using a photo or PDF the user attached to the chat. lrNumber is the LR number printed on the signed copy: ask the user for it. attachment is the file name or its position (1, 2...); leave it out when only one file is attached. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'Shipment number, e.g. SH-1042' },
        lrNumber: { type: 'string', description: 'LR number as on the signed copy' },
        attachment: { type: 'string', description: 'File name or position of the attached POD photo' },
        remarks: { type: 'string', description: 'Optional, up to 200 characters' },
      },
      required: ['number', 'lrNumber'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const lrNumber = str(args.lrNumber).slice(0, 30);
    if (!lrNumber) throw badRequest('Ask the user for the LR number printed on the signed copy.');
    const file = pickAttachment(ctx, str(args.attachment));
    const { matched } = await checkPod(trip.id, ctx.companyId, lrNumber);
    const remarks = str(args.remarks).slice(0, 200);
    const lines = [
      ...loadLines(state),
      { label: 'Photo', value: file.name },
      { label: 'LR number on copy', value: lrNumber },
      { label: 'Matches the issued LR', value: matched ? 'Yes' : 'No: the shipper will review this POD' },
    ];
    if (remarks) lines.push({ label: 'Remarks', value: remarks });
    return {
      payload: { tripId: trip.id, number: trip.number, lrNumber, remarks, attachmentId: file.id },
      lines,
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const photo = await readAttachment(owner(ctx), String(payload.attachmentId));
    const after = await uploadPodTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      lrNumber: String(payload.lrNumber),
      remarks: str(payload.remarks) || null,
      photoUrl: null,
      photo,
    });
    // The POD keeps its own stored copy; the chat's temporary file goes.
    await consumeAttachment(owner(ctx), String(payload.attachmentId));
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `POD uploaded for ${payload.number}`,
      ),
    };
  },
};
