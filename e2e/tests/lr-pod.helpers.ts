import { expect, type APIRequestContext } from '@playwright/test';
import { uniq } from './helpers';
import { driveToDrop, portalTrip } from './portals.helpers';

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A valid GSTIN for a state code and PAN: written out here (GSTN mod-36 check digit) so the tests do not lean on the backend's own helper. */
export function gstinFor(stateCode: string, pan: string, entity = '1') {
  const first14 = `${stateCode}${pan}${entity}Z`;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return `${first14}${CHARS[(36 - (sum % 36)) % 36]}`;
}

/** A random but well-formed PAN (AAAAA9999A). */
export function randomPan() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = () => L[Math.floor(Math.random() * L.length)];
  return `${pick()}${pick()}${pick()}${pick()}${pick()}${String(Math.floor(Math.random() * 9000) + 1000)}${pick()}`;
}

/** A PIN-like unique tag for names that must not collide between runs. */
export const tag = () => uniq();

/** A GSTIN published as a valid example (Maharashtra); the helper above must reproduce it (guards the helper). */
export const SEEDED_GSTIN = { value: '27AAPFU0939F1ZV', state: '27', pan: 'AAPFU0939F' };

/** A portal trip (FreshMart, 10 cartons, LR issued, app driver) taken to the drop and delivered by the driver: waiting for the POD and the receipt. */
export async function deliveredPortalTrip(request: APIRequestContext, opts: { consignee?: string } = {}) {
  const t = await portalTrip(request, opts);
  await driveToDrop(t.driver.app, t.trip.id);
  const del = await t.driver.app.post(`/driver/trips/${t.trip.id}/steps`, { step: 'DELIVERED', goodQty: 10, damagedQty: 0 });
  expect(del.status(), await del.text()).toBe(200);
  return t;
}

/** Reads `error` from a refused response. */
export const errOf = async (res: { json(): Promise<any> }) => (await res.json()).error as { code: string; message: string; fields?: Record<string, string>; details?: any; duplicateOf?: any };
