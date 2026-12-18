import { execFileSync } from 'child_process';
import path from 'path';
import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import type { asUser } from './helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

/** The smallest bytes that start like each real file type. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

/** The driver's phone: no login, only the link token in the X-Driver-Link header. */
export function driverPhone(request: APIRequestContext, token?: string) {
  const headers: Record<string, string> = token === undefined ? {} : { 'X-Driver-Link': token };
  const url = (p: string) => `${API_URL}/driver-chat${p}`;
  return {
    get: (p = '') => request.get(url(p), { headers }),
    post: (p: string, data: unknown = {}) => request.post(url(p), { headers, data }),
    pod: (file?: { name: string; mimeType: string; buffer: Buffer }, fields: Record<string, string> = {}) =>
      request.post(url('/pod'), { headers, multipart: { ...fields, ...(file ? { photo: file } : {}) } }),
  };
}

/** The carrier makes a link for the trip; returns the token in it. */
export async function newLink(carrier: Client, tripId: string) {
  const res = await carrier.post(`/carrier/loads/${tripId}/driver-link`, {});
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()).path as string).replace('/d/', '');
}

/** Runs one update in the TEST database, for states no API route can set up (an expired link, for example). */
function testDb(code: string, ...args: string[]) {
  const url = testDatabaseUrl();
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('Refusing to write: not a test database.');
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();const a=process.argv.slice(1);(async()=>{${code}})().finally(()=>p.$disconnect())`;
  execFileSync('node', ['-e', script, ...args], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}

export const expireLinks = (tripId: string) =>
  testDb('await p.driverLink.updateMany({where:{tripId:a[0]},data:{expiresAt:new Date(Date.now()-1000)}})', tripId);
export const setDriverActive = (driverId: string, on: boolean) =>
  testDb("await p.driver.update({where:{id:a[0]},data:{isActive:a[1]==='1'}})", driverId, on ? '1' : '0');
