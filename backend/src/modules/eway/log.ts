import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { EwayProviderError, type ProviderCtx } from './eway.provider';

const SECRET_KEY = /token|secret|password|passwd|authorization|credential|apikey|api_key|appkey|app_key|client_?id|client_?secret|^sek$|authtoken/i;

/** A copy of a request or response safe to store: values under token, secret or password style keys are replaced. */
export function redact(value: unknown): Prisma.InputJsonValue {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v instanceof Date) return v.toISOString();
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? '[redacted]' : walk(x)]));
    return v;
  };
  return (walk(value) ?? {}) as Prisma.InputJsonValue;
}

export type EwbOperation = 'GENERATE' | 'GET' | 'GET_BY_DOC' | 'UPDATE_VEHICLE' | 'CANCEL' | 'EXTEND' | 'CONSOLIDATE' | 'PRINT' | 'AUTH';

/** Runs one provider call and writes one EwbApiLog row (redacted), whether it worked or not. Logging never fails the call. */
export async function logged<T>(
  op: EwbOperation,
  provider: string,
  c: ProviderCtx,
  request: unknown,
  ewayBillId: string | null,
  run: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  const write = async (ok: boolean, response: unknown, errorCode: string | null) => {
    try {
      await prisma.ewbApiLog.create({
        data: {
          carrierId: c.carrierId,
          tripId: c.tripId ?? null,
          ewayBillId,
          operation: op,
          provider,
          request: redact(request),
          response: response == null ? undefined : redact(response),
          ok,
          errorCode,
          durationMs: Date.now() - started,
          actorId: c.actorId,
        },
      });
    } catch {
      /* a log must not fail the business action */
    }
  };
  try {
    const out = await run();
    await write(true, out, null);
    return out;
  } catch (e) {
    const code = e instanceof EwayProviderError ? (e.providerCode ?? e.kind) : 'ERROR';
    await write(false, { message: (e as Error).message }, code);
    throw e;
  }
}
