import type { Family, Level } from './taxonomy.js';

/** Bump when rules change, so stored roles can be re-classified (DATA_MODEL `classifier_version`). */
export const CLASSIFIER_VERSION = 'title-v0.2';

export type TitleClassification =
  | { inScope: true; family: Family; level: Level; rule: string }
  | { inScope: false; reason: string };

// Titles that mention "product" but are out of scope (PRD §5.1).
const EXCLUDE: ReadonlyArray<[RegExp, string]> = [
  [/\bproduct marketing\b/, 'product marketing'],
  [/\bmarketing\b/, 'marketing'],
  [/\b(technical )?program manag/, 'program management'],
  [/\bproject manag/, 'project management'],
  [/\bproduct (operations|ops)\b/, 'product operations'],
  [/\bproduct (design|designer)\b/, 'product design'],
  [/\b(ux|ui) designer\b|\bdesigner\b/, 'design'],
  [/\bproduct (analyst|analytics)\b|\banalyst\b|\bdata scien/, 'analytics'],
  [/\bproduct (engineer|engineering)\b|\bsoftware engineer\b|\bengineer\b/, 'engineering'],
  [/\bproduct (specialist|support|expert|consultant|trainer|counsel)\b/, 'product specialist'],
  [/\b(sales|account (executive|manager)|solutions? consultant)\b/, 'sales'],
  [/\bproduct (security|finance|quality|legal|sourcing|safety)\b/, 'other product function'],
  [/\b(director|vp|vice president|head),? (of )?engineering\b(?! (and|&))/, 'engineering'],
  [/\bexecutive assistant\b|\bassistant to\b|\bchief of staff\b/, 'support staff'],
  [/\b(intern|internship|co-op)\b/, 'internship'],
  [/\b(recruiter|talent)\b/, 'recruiting'],
];

// Phrases that make a title in scope. Order matters only for the reported rule.
const INCLUDE: ReadonlyArray<[RegExp, string]> = [
  [/\bchief product officer\b|\bcpo\b/, 'cpo'],
  [/\bhead of product\b|\bproduct head\b/, 'head of product'],
  [/\b(vp|svp|evp|vice president)\b.*\bproduct\b/, 'vp product'],
  [/\btechnical product manag/, 'technical product manager'],
  [/\bproduct owner\b/, 'product owner'],
  [/\bproduct manag(er|ement)\b/, 'product manager'],
  [/\bdirector\b.*\bproduct\b|\bproduct director\b/, 'director of product'],
  [/\bproduct lead\b|\blead,? product\b|\bproduct leader\b/, 'product lead'],
  [/\bgeneral manager\b.*\bproduct\b|\bproduct\b.*\bgeneral manager\b/, 'gm product'],
  [/\bapm\b|\bassociate product manag/, 'apm'],
];

// "Sr PM, Growth" is a product manager; a bare "PM", or one on a building site, may not be.
const LEVEL_PM =
  /\b(senior|group|principal|staff|lead) pm\b(?!.*\b(project|program|construction|facilities|maintenance|shift)\b)/g;

function normalize(title: string): string {
  return title
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/\bsr\.?(?=\s)/g, 'senior')
    .replace(/\bmgr\b/g, 'manager')
    .replace(/\bdir\.?(?=\s)/g, 'director')
    .replace(/\bv\.p\.?/g, 'vp')
    .replace(/\bgpm\b/g, 'group product manager')
    .replace(LEVEL_PM, '$1 product manager')
    .replace(/\s+/g, ' ')
    .trim();
}

function levelOf(t: string): Level {
  if (/\bchief product officer\b|\bcpo\b|\bhead of product\b|\bproduct head\b/.test(t))
    return 'head_cpo';
  // An assistant or associate vice president is a bank grade well below VP.
  if (/(?<!\b(assistant|associate) )\b(vp|svp|evp|vice president)\b/.test(t)) return 'vp';
  if (/\b(senior|executive) director\b/.test(t)) return 'senior_director';
  if (/\bdirector\b/.test(t)) return 'director';
  if (
    /\bgroup product manager\b|\bgpm\b|\bmanager,? (of )?product management\b|\bproduct management manager\b/.test(
      t,
    )
  )
    return 'group_manager';
  if (/\b(principal|staff|lead|distinguished)\b/.test(t)) return 'lead_principal_staff';
  if (/\bsenior\b/.test(t)) return 'senior';
  if (/\bassociate product manag|\bapm\b|\bjunior\b|\bentry/.test(t)) return 'apm';
  return 'pm';
}

function familyOf(t: string, level: Level): Family {
  if (/\btechnical product manag/.test(t)) return 'tpm';
  if (/\bproduct owner\b/.test(t)) return 'po';
  if (level === 'head_cpo' || level === 'vp' || /\bgeneral manager\b/.test(t)) return 'leadership';
  return 'pm';
}

/** Rule-based title classifier (CRAWLER §5). Pure; no I/O. */
export function classifyTitle(rawTitle: string): TitleClassification {
  const t = normalize(rawTitle);
  if (!t) return { inScope: false, reason: 'empty title' };

  const include = INCLUDE.find(([re]) => re.test(t));
  if (!include) return { inScope: false, reason: 'no product-management phrase' };

  // A title with an explicit PM phrase ("Senior Product Manager, Sales Platform") is
  // in scope whatever its domain words; only hard exclusions apply. Weaker matches
  // ("Director, Product Marketing", "VP Product Design") go through every exclusion.
  const pmCore =
    /\bproduct manag(er|ement)\b|\bproduct owner\b|\bhead of product\b(?! (design|operations|ops|marketing|analytics|engineering|security|finance|quality|legal|support)\b)|\bchief product officer\b/;
  const hardExclusions = new Set([
    'internship',
    'support staff',
    'recruiting',
    'product marketing',
    'program management',
  ]);
  const exclude = EXCLUDE.find(
    ([re, reason]) => re.test(t) && (!pmCore.test(t) || hardExclusions.has(reason)),
  );
  if (exclude) return { inScope: false, reason: exclude[1] };

  const level = levelOf(t);
  return { inScope: true, family: familyOf(t, level), level, rule: include[1] };
}
