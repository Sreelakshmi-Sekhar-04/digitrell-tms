import { mkdirSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { BOOKED, deliveryCode, readyTrip } from './lr.helpers';
import { db } from './driver.notify.helpers';
import { driverSays, mockRequests, mockReset, mockStageFile } from './whatsapp.mock';

/**
 * Transcript of the driver's WhatsApp conversation, replayed against the mock Wati and drawn as a chat page.
 * It is a picture of what our code sent and received, not of real WhatsApp. Run: npx playwright test --project=capture whatsapp
 * Images go to e2e/captures/whatsapp.
 */
const OUT = path.join(__dirname, '..', '..', 'docs', 'integrations', 'whatsapp-screenshots');
const TEXT = '/api/ext/v3/conversations/messages/text';
const INTERACTIVE = '/api/ext/v3/conversations/messages/interactive';
const TEMPLATE = '/api/ext/v3/messageTemplates/send';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

type Msg = { at: number; side: 'driver' | 'business'; text: string; chips?: string[]; stage: number };
const q = (code: string) => JSON.parse(db(`console.log(JSON.stringify(await (async()=>{${code}})()))`));
const phoneOf = (driverId: string) => db(`console.log((await p.driver.findUnique({where:{id:'${driverId}'}})).phone)`).replace(/\D/g, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function page(msgs: Msg[]) {
  const rows = msgs
    .map((m) => {
      const chips = (m.chips ?? []).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
      return `<div class="row ${m.side}"><div class="bubble">${esc(m.text)}${chips ? `<div class="chips">${chips}</div>` : ''}</div></div>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:Segoe UI,Arial,sans-serif;background:#e5ddd5}
h1{margin:0;padding:14px 20px;background:#b45309;color:#fff;font-size:16px}
.chat{max-width:620px;margin:0 auto;padding:16px}
.row{display:flex;margin:6px 0}.row.driver{justify-content:flex-end}
.bubble{max-width:75%;padding:8px 12px;border-radius:10px;font-size:14px;white-space:pre-wrap;background:#fff}
.driver .bubble{background:#dcf8c6}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.chip{border:1px solid #0a7;color:#0a7;border-radius:14px;padding:3px 10px;font-size:12px;background:#fff}
</style></head><body><h1>Mock Wati: not real WhatsApp</h1><div class="chat">${rows}</div></body></html>`;
}

/** Outbound sends to this number from the mock's log, as chat messages. */
async function outbound(request: APIRequestContext, phone: string): Promise<Msg[]> {
  const out: Msg[] = [];
  for (const r of await mockRequests(request)) {
    if (r.method !== 'POST') continue;
    const b = r.body as {
      target?: string; text?: string; template_name?: string;
      recipients?: { phone_number: string; custom_params: { name: string; value: string }[] }[];
      button_message?: { body: string; buttons: { text: string }[] };
      list_message?: { body?: string; sections: { rows: { title: string }[] }[] };
    };
    const at = Date.parse(r.at);
    if (r.path === TEMPLATE) {
      const rec = b.recipients?.find((x) => x.phone_number.replace(/\D/g, '') === phone);
      if (rec) out.push({ at, side: 'business', stage: 0, text: `Template ${b.template_name}\n` + rec.custom_params.map((p) => `${p.name}: ${p.value}`).join('\n'), chips: ['Accept', 'Reject'] });
    } else if (b.target?.replace(/\D/g, '') === phone) {
      if (r.path === TEXT && b.text !== undefined) out.push({ at, side: 'business', stage: 0, text: b.text });
      if (r.path === INTERACTIVE && b.button_message) out.push({ at, side: 'business', stage: 0, text: b.button_message.body, chips: b.button_message.buttons.map((x) => x.text) });
      if (r.path === INTERACTIVE && b.list_message) out.push({ at, side: 'business', stage: 0, text: b.list_message.body ?? '', chips: b.list_message.sections.flatMap((s) => s.rows.map((x) => x.title)) });
    }
  }
  return out;
}

test('capture the WhatsApp driver transcript', async ({ page: pg, request }) => {
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });
  await mockReset(request);

  const anita = await shipperHead(request);
  const trip = await readyTrip(request, anita, await refs(anita));
  const driverId: string = trip.driver.id;
  await expect.poll(() => q(`return (await p.whatsAppOutbox.findMany({where:{driverId:'${driverId}',kind:'TRIP_ASSIGNED',state:'QUEUED'}})).length`)).toBe(0);
  const phone = phoneOf(driverId);

  const inbound: Msg[] = [];
  const stages: string[] = ['01-assignment'];
  let stage = 0;
  const startStage = (name: string) => { stage = stages.length; stages.push(name); };
  const settle = (id: string) => expect.poll(() => q(`return (await p.whatsAppEvent.findUnique({where:{waEventKey:'in:${id}'}}))?.processedAt ?? null`), { timeout: 15_000 }).not.toBeNull();
  const say = async (label: string, m: Parameters<typeof driverSays>[2], chip = true) => {
    const at = Date.now();
    const id = await driverSays(request, phone, m);
    await settle(id);
    inbound.push({ at, side: 'driver', stage, text: label, chips: chip && m.button ? [m.button] : undefined });
  };
  const photo = async () => {
    const id = `wamid.${randomUUID()}`;
    await mockStageFile(request, id, 'image/png', PNG.toString('base64'));
    const at = Date.now();
    await driverSays(request, phone, { type: 'image', id, text: '' });
    await settle(id);
    inbound.push({ at, side: 'driver', stage, text: '[photo]' });
  };

  await say('Accept', { button: 'Accept' });
  startStage('02-reached-pickup'); await say('Reached pickup', { button: 'Reached pickup' });
  startStage('03-loaded'); await say('Loaded', { button: 'Loaded' });
  startStage('04-delay'); await say('Delay', { button: 'Delay' });
  await say('Traffic at toll', { text: 'Traffic at toll' });
  startStage('05-reached-drop'); await say('Reached drop', { button: 'Reached drop' });

  // The carrier marks it delivered with the delivery code, as the media spec does.
  const divya = await asUser(request, USERS.carrierTraffic);
  const res = await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp: await deliveryCode(request, trip.id) });
  expect(res.status(), await res.text()).toBe(200);

  startStage('06-pod'); await photo(); await say('POD', { button: 'POD' });
  startStage('07-receipt'); await photo(); await say('Receipt', { button: 'Receipt' });
  await say('Toll', { list: 'Toll' }, false);
  await say('850', { text: '850' });

  // Interleave by time: what the driver sent and what the mock was asked to send.
  const sent = await outbound(request, phone);
  // An outbound belongs to the stage of the latest driver message sent before it.
  for (const o of sent) o.stage = inbound.filter((i) => i.at <= o.at).pop()?.stage ?? 0;
  const all = [...inbound, ...sent].sort((a, b) => a.at - b.at);
  expect(sent.length).toBeGreaterThan(6);

  const shot = async (name: string, msgs: Msg[]) => {
    await pg.setContent(page(msgs));
    await pg.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  };
  await shot('00-full-transcript', all);
  for (let i = 0; i < stages.length; i++) await shot(stages[i], all.filter((m) => m.stage === i));
});
