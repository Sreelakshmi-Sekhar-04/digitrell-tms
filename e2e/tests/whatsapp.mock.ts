import type { APIRequestContext } from '@playwright/test';
import { WATI_MOCK_URL } from '../test-env';

/** Test-side helpers for the local mock Wati (e2e/mocks/wati-mock.ts). */
export interface MockRequest { at: string; method: string; path: string; query: Record<string, string>; hasAuth: boolean; body: unknown }

export async function mockReset(request: APIRequestContext) {
  await request.post(`${WATI_MOCK_URL}/__mock/reset`);
}

/** Queues a canned response for requests whose path starts with `path` (with or without /api/ext/v3). */
export async function mockNext(
  request: APIRequestContext,
  next: { path: string; status: number; body?: unknown; delayMs?: number; headers?: Record<string, string>; times?: number },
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
