import type { APIRequestContext } from '@playwright/test';
import { randomUUID } from 'crypto';
import { API_URL, WATI_MOCK_URL, WATI_TEST_TOKEN } from '../test-env';

/** Test-side helpers for the local mock Wati (e2e/mocks/wati-mock.ts). */
export interface MockRequest { at: string; method: string; path: string; query: Record<string, string>; hasAuth: boolean; body: unknown }

export async function mockReset(request: APIRequestContext) {
  await request.post(`${WATI_MOCK_URL}/__mock/reset`);
}

/** Queues a canned response for requests whose path starts with `path` (with or without /api/ext/v3). */
export async function mockNext(
  request: APIRequestContext,
  next: { path: string; status: number; body?: unknown; delayMs?: number; bodyDelayMs?: number; headers?: Record<string, string>; times?: number },
) {
  await request.post(`${WATI_MOCK_URL}/__mock/next`, { data: next });
}

export async function mockRequests(request: APIRequestContext, since?: string): Promise<MockRequest[]> {
  const res = await request.get(`${WATI_MOCK_URL}/__mock/requests${since ? `?since=${encodeURIComponent(since)}` : ''}`);
  return (await res.json()).requests as MockRequest[];
}

export async function mockStageFile(request: APIRequestContext, messageId: string, mimeType: string, base64: string) {
  await request.put(`${WATI_MOCK_URL}/__mock/files/${encodeURIComponent(messageId)}`, { data: { mimeType, base64 } });
}

/**
 * A driver's WhatsApp message as Wati posts it to our webhook (a fresh whatsappMessageId unless `id` is given).
 * `button`: a tapped reply button; `list`: a picked list row (its title); otherwise `text` with `type` (default text).
 * Returns the message id (the event key is `in:<id>`).
 */
export async function driverSays(
  request: APIRequestContext,
  phone: string,
  m: { text?: string; button?: string; list?: string; type?: string; id?: string },
) {
  const id = m.id ?? `wamid.${randomUUID()}`;
  const base = { eventType: 'message', id: randomUUID(), whatsappMessageId: id, waId: phone, senderName: 'Driver', timestamp: String(Math.floor(Date.now() / 1000)) };
  const data = m.button
    ? { ...base, type: 'button', text: m.button, buttonReply: { text: m.button, payload: m.button } }
    : m.list
      ? { ...base, type: 'interactive', text: m.list, listReply: { title: m.list, id: m.list, description: '' } }
      : { ...base, type: m.type ?? 'text', text: m.text ?? '' };
  const res = await request.post(`${API_URL}/webhooks/wati/${WATI_TEST_TOKEN}`, { data });
  if (res.status() !== 200) throw new Error(`webhook answered ${res.status()}`);
  return id;
}
