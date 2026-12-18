import { execFileSync, spawn } from 'child_process';
import path from 'path';
import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import type { asUser } from './helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

/** The smallest bytes that start like each real file type. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF'), Buffer.alloc(8), Buffer.from([0xff, 0xd9])]);

/** The driver's phone: no login, only the link token in the X-Driver-Link header. */
export function driverPhone(request: APIRequestContext, token?: string) {
  const headers: Record<string, string> = token === undefined ? {} : { 'X-Driver-Link': token };
  const url = (p: string) => `${API_URL}/driver-chat${p}`;
  return {
    get: (p = '') => request.get(url(p), { headers }),
    post: (p: string, data: unknown = {}) => request.post(url(p), { headers, data }),
    /** Any body at all, sent to the POD route under the given content type. */
    raw: (contentType: string, body: string) =>
      request.post(url('/pod'), { headers: { ...headers, 'Content-Type': contentType }, data: Buffer.from(body, 'latin1') }),
    multipart: (parts: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>) =>
      request.post(url('/pod'), { headers, multipart: parts }),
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

/** A node script on the TEST database only. */
function testDbScript(code: string) {
  const url = testDatabaseUrl();
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('Refusing to write: not a test database.');
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();const a=process.argv.slice(1);(async()=>{${code}})().finally(()=>p.$disconnect())`;
  return { script, opts: { cwd: path.join(__dirname, '..', '..', 'backend'), env: { ...process.env, DATABASE_URL: url } } };
}

/** Runs one update in the TEST database, for states no API route can set up (an expired link, for example). */
function testDb(code: string, ...args: string[]) {
  const { script, opts } = testDbScript(code);
  execFileSync('node', ['-e', script, ...args], { ...opts, stdio: 'pipe' });
}

/** Cancels the trip in a transaction that stays open for a second. Resolves once the row is locked; `done` ends with the commit. */
export async function slowCancel(tripId: string) {
  const { script, opts } = testDbScript(
    "await p.$transaction(async(t)=>{await t.trip.update({where:{id:a[0]},data:{status:'CANCELLED',cancelledAt:new Date()}});console.log('locked');await new Promise(r=>setTimeout(r,1000))})",
  );
  const child = spawn('node', ['-e', script, tripId], { ...opts, stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise<void>((ok, fail) => child.on('exit', (c) => (c === 0 ? ok() : fail(new Error(`slowCancel exited with ${c}`)))));
  await Promise.race([new Promise<void>((ok) => child.stdout.once('data', () => ok())), done]);
  return { done };
}

export const expireLinks = (tripId: string) =>
  testDb('await p.driverLink.updateMany({where:{tripId:a[0]},data:{expiresAt:new Date(Date.now()-1000)}})', tripId);
export const setDriverActive = (driverId: string, on: boolean) =>
  testDb("await p.driver.update({where:{id:a[0]},data:{isActive:a[1]==='1'}})", driverId, on ? '1' : '0');
/** Names the driver and sets the language their chat opens in. */
export const setDriver = (driverId: string, d: { name?: string; language?: string }) =>
  testDb('await p.driver.update({where:{id:a[0]},data:JSON.parse(a[1])})', driverId, JSON.stringify(d));
