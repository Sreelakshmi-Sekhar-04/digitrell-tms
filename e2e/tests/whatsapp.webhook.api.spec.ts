import { createHash } from 'crypto';
import { expect, test } from '@playwright/test';
import { API_URL, WATI_TEST_TOKEN } from '../test-env';
import { db } from './driver.notify.helpers';
import { execSync } from 'child_process';
import path from 'path';

const HOOK = `${API_URL}/webhooks/wati`;
const uid = () => `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
const waitFor = async (fn: () => string, want: string) => {
  for (let i = 0; i < 40; i++) {
    if (fn() === want) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  expect(fn()).toBe(want);
};

test.describe('Wati webhook', () => {
  test('wrong token is 404', async ({ request }) => {
    const res = await request.post(`${HOOK}/not-the-token-not-the-token-not-the-token`, { data: { eventType: 'message', id: uid() } });
    expect(res.status()).toBe(404);
    expect((await res.json()).error.code).toBe('NOT_FOUND');
  });

  test('no token is 404', async ({ request }) => {
    const res = await request.post(HOOK, { data: { eventType: 'message', id: uid() } });
    expect(res.status()).toBe(404);
    expect((await res.json()).error.code).toBe('NOT_FOUND');
  });

  test('garbage body is 200 and logged IGNORED', async ({ request }) => {
    const body = JSON.stringify({ nonsense: uid() });
    const res = await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: body, headers: { 'content-type': 'application/json' } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const key = `invalid:${createHash('sha256').update(body).digest('hex')}`;
    expect(db(`const e=await p.whatsAppEvent.findUnique({where:{waEventKey:'${key}'}});console.log(e.status+'/'+e.outcome)`)).toBe('IGNORED/INVALID');
  });

  test('duplicate inbound processed once', async ({ request }) => {
    const id = uid();
    const ev = { eventType: 'message', id, whatsappMessageId: id, waId: '919876543210', type: 'text', text: 'hi' };
    const rs = await Promise.all([1, 2, 3].map(() => request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: ev })));
    expect(rs.map((r) => r.status())).toEqual([200, 200, 200]);
    expect(db(`console.log(String(await p.whatsAppEvent.count({where:{waEventKey:'in:${id}'}})))`)).toBe('1');
  });

  test('delivered then read then late delivered', async ({ request }) => {
    const w = uid();
    const ob = db(`const o=await p.whatsAppOutbox.create({data:{kind:'REPLY',phoneMasked:'******3210',watiMessageId:'${w}',state:'ACCEPTED'}});console.log(o.id)`);
    const send = (eventType: string) =>
      request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: { eventType, id: uid(), whatsappMessageId: w, statusString: eventType } });
    expect((await send('sentMessageREAD_v2')).status()).toBe(200);
    await waitFor(() => db(`console.log((await p.whatsAppOutbox.findUnique({where:{id:'${ob}'}})).state)`), 'READ');
    expect((await send('sentMessageDELIVERED_v2')).status()).toBe(200);
    await waitFor(() => db(`console.log(String(await p.whatsAppEvent.count({where:{eventType:'sentMessageDELIVERED_v2',processedAt:{not:null},waEventKey:{contains:'${w}'}}})))`), '1');
    expect(db(`console.log((await p.whatsAppOutbox.findUnique({where:{id:'${ob}'}})).state)`)).toBe('READ');
  });

  test('status matches by local message id when Wati id is unknown', async ({ request }) => {
    const ob = db(`const o=await p.whatsAppOutbox.create({data:{kind:'REPLY',phoneMasked:'******3210',state:'ACCEPTED'}});console.log(o.id)`);
    await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: { eventType: 'sentMessageDELIVERED_v2', id: uid(), localMessageId: ob } });
    await waitFor(() => db(`console.log((await p.whatsAppOutbox.findUnique({where:{id:'${ob}'}})).state)`), 'DELIVERED');
  });

  test('failed does not overwrite delivered', async ({ request }) => {
    const w = uid();
    const ob = db(`const o=await p.whatsAppOutbox.create({data:{kind:'REPLY',phoneMasked:'******3210',watiMessageId:'${w}',state:'DELIVERED'}});console.log(o.id)`);
    const r = await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: { eventType: 'templateMessageFailed', id: uid(), whatsappMessageId: w } });
    expect(r.status()).toBe(200);
    await waitFor(() => db(`console.log(String(await p.whatsAppEvent.count({where:{eventType:'templateMessageFailed',waEventKey:{contains:'${w}'},processedAt:{not:null}}})))`), '1');
    expect(db(`console.log((await p.whatsAppOutbox.findUnique({where:{id:'${ob}'}})).state)`)).toBe('DELIVERED');
  });

  test('body over 256kb is 200 and logged INVALID', async ({ request }) => {
    const body = JSON.stringify({ eventType: 'message', id: uid(), text: 'x'.repeat(300 * 1024) });
    const res = await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: body, headers: { 'content-type': 'application/json' } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const key = `invalid:${createHash('sha256').update(`too-large:${Buffer.byteLength(body)}`).digest('hex')}`;
    expect(db(`const e=await p.whatsAppEvent.findUnique({where:{waEventKey:'${key}'}});console.log(e.status+'/'+e.outcome)`)).toBe('IGNORED/INVALID');
  });

  test('id over 200 characters is 200 and logged INVALID', async ({ request }) => {
    const body = JSON.stringify({ eventType: 'message', id: 'a'.repeat(201), waId: '919876543210' });
    const res = await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: body, headers: { 'content-type': 'application/json' } });
    expect(res.status()).toBe(200);
    const key = `invalid:${createHash('sha256').update(body).digest('hex')}`;
    expect(db(`const e=await p.whatsAppEvent.findUnique({where:{waEventKey:'${key}'}});console.log(e.status+'/'+e.outcome)`)).toBe('IGNORED/INVALID');
  });

  test('redactPath hides the webhook token in logged paths', () => {
    const out = execSync(`node -e "require('ts-node').register({transpileOnly:true});console.log(require('./src/utils/redact-path').redactPath('/api/webhooks/wati/${WATI_TEST_TOKEN}'))"`, {
      cwd: path.join(__dirname, '..', '..', 'backend'),
    }).toString();
    expect(out).not.toContain(WATI_TEST_TOKEN);
    expect(out).toContain('/api/webhooks/wati/[redacted]');
  });

  test('no payload stored', async ({ request }) => {
    const id = uid();
    await request.post(`${HOOK}/${WATI_TEST_TOKEN}`, { data: { eventType: 'message', id, whatsappMessageId: id, waId: '919876543210', type: 'text', text: 'SECRET-TEXT-123' } });
    const row = db(`console.log(JSON.stringify(await p.whatsAppEvent.findUnique({where:{waEventKey:'in:${id}'}})))`);
    expect(row).toContain(`in:${id}`);
    expect(row).not.toContain('SECRET-TEXT-123');
    expect(row).not.toContain('919876543210');
  });
});
