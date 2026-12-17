/**
 * Pickup and drop from what the user wrote ("Chennai to Bangalore", "to Bangalore from Chennai", "Chennai se Bangalore"),
 * resolved against the company's active saved addresses by name or by city (Bangalore = Bengaluru). Pure: no database.
 * Rules: whole words only; a name beats a city; a city with several eligible addresses is never guessed; pickup and drop
 * differ; with two places and no cue the first is the pickup; a single place needs a clear cue.
 */
import type { Address } from '@prisma/client';
import { norm, matchAddress } from './tools/booking.tools';

type Role = 'P' | 'D';
interface Mention {
  s: number;
  e: number;
  /** The address when the words are an address name; undefined when only a city. */
  name?: Address;
  city?: string;
}

const tokens = (s: string) => norm(s).split(' ').filter(Boolean);

function findAll(hay: string[], needle: string[]): number[] {
  const at: number[] = [];
  if (!needle.length) return at;
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, k) => hay[i + k] === w)) at.push(i);
  return at;
}

const eligible = (rows: Address[], role: Role) => rows.filter((a) => (role === 'P' ? a.kind !== 'DROP' : a.kind !== 'PICKUP'));

/** The address a mention means for a role: undefined when none or when a city has several (never a guess). */
function resolve(m: Mention, rows: Address[], role: Role): Address | undefined {
  if (m.name) return eligible([m.name], role)[0];
  const hits = eligible(rows, role).filter((a) => norm(a.city) === m.city);
  return hits.length === 1 ? hits[0] : undefined;
}

function mentionsIn(line: string, rows: Address[]): { toks: string[]; list: Mention[] } {
  const toks = tokens(line);
  const names: Mention[] = [];
  for (const a of rows) {
    const nt = tokens(a.name);
    if (norm(a.name).length < 3) continue;
    for (const s of findAll(toks, nt)) names.push({ s, e: s + nt.length, name: a });
  }
  // The longest name wins where two overlap.
  names.sort((x, y) => y.e - y.s - (x.e - x.s) || x.s - y.s);
  const kept: Mention[] = [];
  for (const m of names) if (!kept.some((k) => m.s < k.e && k.s < m.e)) kept.push(m);
  const cities: Mention[] = [];
  for (const city of new Set(rows.map((a) => norm(a.city)))) {
    const ct = city.split(' ');
    for (const s of findAll(toks, ct)) {
      const e = s + ct.length;
      // Inside an address name (a Chennai Road depot is not Chennai), or right after the name of an address in this city ("Ambattur DC, Chennai"): not a place of its own.
      if (kept.some((k) => s < k.e && k.s < e)) continue;
      const own = kept.find((k) => k.name && k.e === s && norm(k.name.city) === city);
      if (own) {
        own.e = e;
        continue;
      }
      cities.push({ s, e, city });
    }
  }
  return { toks, list: [...kept, ...cities].sort((a, b) => a.s - b.s) };
}

/** What the words around a place say about its role. The word before wins over the word after. */
function cue(toks: string[], m: Mention): Role | undefined {
  const before = toks[m.s - 1];
  const after = toks[m.e];
  if (before === 'from') return 'P';
  if (before === 'to' || before === 'till' || before === 'into' || before === 'towards') return 'D';
  if (after === 'se') return 'P';
  if (after === 'tak' || after === 'ko') return 'D';
  if (after === 'to') return 'P';
  return undefined;
}

export interface Route {
  pickup?: Address;
  drop?: Address;
}

function fromLine(line: string, rows: Address[]): Route {
  const { toks, list } = mentionsIn(line, rows);
  // A place no pickup or drop address could be is not a place here.
  const ms = list.filter((m) => resolve(m, rows, 'P') || resolve(m, rows, 'D') || (m.city && rows.some((a) => norm(a.city) === m.city)));
  const out: Route = {};
  const pick = (m: Mention | undefined, role: Role) => (m ? resolve(m, rows, role) : undefined);
  let p: Mention | undefined;
  let d: Mention | undefined;
  if (ms.length >= 2) {
    p = ms.find((m) => cue(toks, m) === 'P');
    d = ms.find((m) => cue(toks, m) === 'D' && m !== p);
    const p0 = p;
    const d0 = d;
    if (p0 && !d0) d = ms.find((m) => m !== p0 && m.s > p0.s) ?? ms.find((m) => m !== p0);
    if (d0 && !p0) p = ms.find((m) => m !== d0 && m.s < d0.s) ?? ms.find((m) => m !== d0);
    if (!p && !d) [p, d] = ms;
  } else if (ms.length === 1) {
    const c = cue(toks, ms[0]);
    if (c === 'P') p = ms[0];
    if (c === 'D') d = ms[0];
  }
  out.pickup = pick(p, 'P');
  out.drop = pick(d, 'D');
  if (out.pickup && out.drop && out.pickup.id === out.drop.id) out.drop = undefined;
  return out;
}

const FREE_LABELS = /^(spoken|typed|message|said|voice)$/i;

/** One line of the user's text: a form answer ("Pickup: ..."), free text, or something else (skipped). */
function fromText(line: string, rows: Address[]): Route {
  // Lines may arrive flattened ("Weight unit: tonnes Spoken: Chennai to Bangalore"): cut at each "Label:".
  const labels = [...line.matchAll(/(?<![A-Za-z])[A-Z][a-z]+(?: [a-z]+){0,3}:/g)];
  const parts: { label?: string; text: string }[] = [{ text: line.slice(0, labels[0]?.index ?? line.length) }];
  labels.forEach((m, i) => {
    const end = labels[i + 1]?.index ?? line.length;
    parts.push({ label: m[0].slice(0, -1).toLowerCase(), text: line.slice(m.index! + m[0].length, end).trim() });
  });
  const out: Route = {};
  for (const p of parts) {
    let r: Route = {};
    if (p.label === 'pickup') r = { pickup: matchAddress(eligible(rows, 'P'), p.text).address };
    else if (p.label === 'drop') r = { drop: matchAddress(eligible(rows, 'D'), p.text).address };
    else if (!p.label || FREE_LABELS.test(p.label)) r = fromLine(p.text, rows);
    out.pickup = out.pickup ?? r.pickup;
    out.drop = out.drop ?? r.drop;
  }
  return out;
}

/** Latest message first (whole), then earlier lines newest first; each side is filled once, from the newest text that gives it. */
export function routeFromUserText(lastText: string | undefined, allText: string | undefined, rows: Address[]): Route {
  const lines = [lastText ?? '', ...(allText ?? '').split('\n').reverse()];
  const route: Route = {};
  const parts = [lastText ? lastText.split('\n') : [], ...lines.slice(1).map((l) => [l])];
  for (const group of parts) {
    // Within one message the lines are read in order, but a message gives its pickup and drop together.
    const got: Route = {};
    for (const line of group) {
      const r = fromText(line, rows);
      got.pickup = got.pickup ?? r.pickup;
      got.drop = got.drop ?? r.drop;
    }
    route.pickup = route.pickup ?? got.pickup;
    if (!route.drop && got.drop && got.drop.id !== route.pickup?.id) route.drop = got.drop;
    if (route.pickup && route.drop) break;
  }
  return route;
}
