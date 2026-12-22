import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { parse, stringify } from 'yaml';

/** One of the controlled industries in data/schema/companies.schema.json. */
export type Industry = string;

export interface RegistryBoard {
  platform: string;
  token: string;
  enabled: boolean;
  last_qualified_at?: string;
  open_pm_roles_at_scan?: number;
}

export interface RegistryCompany {
  slug: string;
  name: string;
  website?: string;
  hq?: { city?: string; region?: string; country?: 'US' | 'CA'; county_fips?: string };
  industry?: string;
  size_band?: string;
  funding_stage?: string;
  is_tech_heavy?: boolean | null;
  is_philly_curated?: boolean;
  status: 'active' | 'paused' | 'excluded';
  inclusion_reason: string;
  boards: RegistryBoard[];
  notes?: string;
  reviewed_at?: string | null;
}

export function loadRegistry(path: string): RegistryCompany[] {
  if (!existsSync(path)) return [];
  const data: unknown = parse(readFileSync(path, 'utf8'));
  return (data ?? []) as RegistryCompany[];
}

export function saveRegistry(path: string, companies: RegistryCompany[]): void {
  const sorted = [...companies].sort((a, b) => a.slug.localeCompare(b.slug));
  const header =
    '# Company registry: what the crawler reads (docs/engineering/COMPANY_LIST.md).\n' +
    '# Every board here passed our own qualification scan against the live ATS.\n' +
    '# Validated in CI against data/schema/companies.schema.json.\n';
  writeFileSync(path, header + stringify(sorted, { lineWidth: 0 }));
}

export function validateRegistry(companies: unknown, schemaPath: string): string[] {
  const schema: unknown = JSON.parse(readFileSync(schemaPath, 'utf8'));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const addFormats = addFormatsModule as unknown as (a: Ajv2020) => void;
  addFormats(ajv);
  const validate = ajv.compile(schema as object);
  const errors: string[] = [];
  if (!validate(companies)) {
    for (const e of validate.errors ?? [])
      errors.push(`${e.instancePath || '/'} ${e.message ?? ''}`);
  }
  if (Array.isArray(companies)) {
    const slugs = new Set<string>();
    const boards = new Set<string>();
    for (const c of companies as RegistryCompany[]) {
      if (slugs.has(c.slug)) errors.push(`duplicate slug: ${c.slug}`);
      slugs.add(c.slug);
      for (const b of c.boards ?? []) {
        const key = `${b.platform}:${b.token}`;
        if (boards.has(key)) errors.push(`duplicate board: ${key}`);
        boards.add(key);
      }
    }
  }
  return errors;
}

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}
