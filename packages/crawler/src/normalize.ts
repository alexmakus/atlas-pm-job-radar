import { createHash } from 'node:crypto';
import {
  CLASSIFIER_VERSION,
  classifyTitle,
  matchUsCa,
  parseLocations,
  type ParsedLocation,
  type WorkplaceType,
} from '@radar/shared';
import { decodeEntities, textOf } from './html.js';
import type { RawJob } from './types.js';

/** The payload `ingest_board` expects for one role. */
export interface NormalizedRole {
  external_id: string;
  title: string;
  family: string;
  level: string;
  classifier_version: string;
  url: string;
  apply_url: string | null;
  workplace_type: WorkplaceType;
  remote_scope: 'us' | 'ca' | 'us_ca' | null;
  employment_type: string | null;
  pay_min: number | null;
  pay_max: number | null;
  pay_currency: string | null;
  pay_source: 'ats_field' | 'description' | null;
  description_excerpt: string;
  description_hash: string | null;
  posted_at: string | null;
  posted_at_precision: 'exact' | 'day' | 'relative' | 'none';
  locations: ParsedLocation[];
}

const EXCERPT_CHARS = 700;

type Pay = Pick<NormalizedRole, 'pay_min' | 'pay_max' | 'pay_currency' | 'pay_source'>;
const NO_PAY: Pay = { pay_min: null, pay_max: null, pay_currency: null, pay_source: null };

/** Annual pay only. Anything outside a plausible salary range is dropped, not guessed. */
export function parsePay(job: RawJob, text: string, canadian: boolean): Pay {
  const plausible = (n: number) => n >= 40_000 && n <= 1_500_000;
  const p = job.pay;
  if (p?.min !== undefined && p.max !== undefined && plausible(p.min) && plausible(p.max)) {
    const currency = p.currency?.toUpperCase();
    if (
      (currency === 'USD' || currency === 'CAD') &&
      p.min <= p.max &&
      !/hour|month|week|day/i.test(p.period ?? '')
    )
      return {
        pay_min: Math.round(p.min),
        pay_max: Math.round(p.max),
        pay_currency: currency,
        pay_source: p.source,
      };
  }
  const amount = String.raw`(\d{2,3}(?:,\d{3})|\d{2,3}(?:\.\d)?\s?[kK])(?:\.\d{2})?`;
  const to = String.raw`(?:\s?/\s?(?:yr|year))?\s*(?:-|–|—|~|up to|to|and)\s*`;
  const patterns = [
    // "$120,000 - $150,000", "CA$130K to CA$160K", "$175,000 USD - $210,000 USD"
    String.raw`(CA|C|US|CAD\s|USD\s)?\$\s?${amount}(?:\s?(?:USD|CAD))?${to}(?:(?:CA|C|US|CAD\s|USD\s)?\$)?\s?${amount}\s?(USD|CAD)?`,
    // "USD 120,000 - 150,000", and "120,000 - 150,000 USD"; without a $ the currency must be named
    String.raw`\b(USD|CAD)\s?${amount}${to}(?:USD|CAD)?\s?${amount}()`,
    String.raw`(?<![\d,$.])()${amount}${to}${amount}\s?(USD|CAD)\b`,
  ];
  const num = (s: string) =>
    /k$/i.test(s) ? Math.round(parseFloat(s) * 1000) : Number(s.replace(/,/g, ''));
  const bands: Array<[number, number, string]> = [];
  for (const m of patterns.flatMap((p) => [...text.matchAll(new RegExp(p, 'g'))])) {
    const min = num(m[2] ?? '');
    const max = num(m[3] ?? '');
    if (!plausible(min) || !plausible(max) || min > max || max > min * 3) continue;
    // "$40,000 to $60,000 bonus" and "$50,000 to $100,000 deals" aren't salary.
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (
      /^\s*(?:(?:annual|sign-?on|signing|target)\s)?(?:bonus|deals?|budget|arr|in (?:arr|revenue))\b/i.test(
        after,
      )
    )
      continue;
    if (
      /\b(?:bonus|deals?|budget|commission|equity)(?:\s(?:range|target|of|from|between|is))*[:\s]*$/i.test(
        before,
      )
    )
      continue;
    const named = m[4] || (/^(USD|CAD)/.exec(m[1] ?? '')?.[0] ?? '');
    const cad =
      named === 'CAD' ||
      m[1] === 'CA' ||
      m[1] === 'C' ||
      (canadian && named !== 'USD' && m[1] !== 'US');
    bands.push([min, max, cad ? 'CAD' : 'USD']);
  }
  // Several bands usually mean several locations; show the full spread in one currency.
  const currency = bands[0]?.[2];
  const same = bands.filter((b) => b[2] === currency);
  if (!currency) return NO_PAY;
  return {
    pay_min: Math.min(...same.map((b) => b[0])),
    pay_max: Math.max(...same.map((b) => b[1])),
    pay_currency: currency,
    pay_source: 'description',
  };
}

function workplaceOf(job: RawJob, locations: ParsedLocation[]): WorkplaceType {
  const hint = (job.workplaceHint ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (hint.includes('hybrid')) return 'hybrid';
  if (hint.includes('remote')) return 'remote';
  if (hint.includes('onsite') || hint.includes('inoffice')) return 'onsite';
  const text = `${job.title} ${job.locations.join(' ')}`.toLowerCase();
  if (/\bhybrid\b/.test(text)) return 'hybrid';
  if (/\bremote\b/.test(text) || locations.some((l) => l.is_remote)) return 'remote';
  if (/\b(on-?site|in[- ]office)\b/.test(text)) return 'onsite';
  return 'unknown';
}

/** Returns null when the job is out of scope: not a PM role, or clearly outside US/Canada. */
export function normalizeJob(job: RawJob): NormalizedRole | null {
  const c = classifyTitle(job.title);
  if (!c.inScope) return null;
  const all = parseLocations(job.locations);
  const inside = all.filter((l) => l.country !== null);
  // Places we can't place ("Remote", "HQ") stay; places we know are elsewhere don't.
  // "Remote - EMEA" is elsewhere, however remote it is.
  const unplaced = all.filter(
    (l) => l.country === null && matchUsCa(l.raw) !== 'other' && (l.is_remote || !/,/.test(l.raw)),
  );
  const locations = inside.length ? inside : unplaced;
  if (all.length > 0 && locations.length === 0) return null;
  if (!inside.length && unplaced.every((l) => !l.is_remote) && all.length > 0) return null;

  // Greenhouse double-encodes its HTML.
  const text = textOf(decodeEntities(job.descriptionHtml ?? ''));
  const workplace = workplaceOf(job, locations);
  const countries = new Set(inside.map((l) => l.country));
  const posted =
    job.postedAt && !Number.isNaN(Date.parse(job.postedAt.value)) ? job.postedAt : null;
  return {
    external_id: job.externalId,
    title: textOf(job.title).slice(0, 300),
    family: c.family,
    level: c.level,
    classifier_version: CLASSIFIER_VERSION,
    url: job.url,
    apply_url: job.applyUrl ?? null,
    workplace_type: workplace,
    remote_scope:
      workplace !== 'remote' || countries.size === 0
        ? null
        : countries.size === 2
          ? 'us_ca'
          : countries.has('CA')
            ? 'ca'
            : 'us',
    employment_type: job.employmentType ?? null,
    ...parsePay(job, text, countries.size === 1 && countries.has('CA')),
    description_excerpt: text.slice(0, EXCERPT_CHARS),
    description_hash: text ? createHash('sha256').update(text).digest('hex').slice(0, 32) : null,
    posted_at: posted?.value ?? null,
    posted_at_precision: posted?.precision ?? 'none',
    locations,
  };
}
