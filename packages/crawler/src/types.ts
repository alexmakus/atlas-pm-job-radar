import type { Platform } from '@radar/shared';

/** A crawlable board: one (platform, token) pair from the company registry. */
export interface Board {
  id: number;
  companyId: number;
  platform: Platform;
  token: string;
  /**
   * Stop after about this many jobs. Discovery only samples a board, and a capped read
   * reports as truncated, so it can never close roles.
   */
  sampleLimit?: number;
  /**
   * Roles this board had open before tonight's read, when the database supplies it. With it,
   * a read that finds none or fewer than half of them is not trusted to count absences.
   */
  openRoles?: number;
}

export type PostedAtPrecision = 'exact' | 'day' | 'relative';

/** One job as read from an ATS, before normalization (CRAWLER.md §2). */
export interface RawJob {
  externalId: string;
  title: string;
  url: string;
  applyUrl?: string;
  locations: string[];
  workplaceHint?: string;
  employmentType?: string;
  postedAt?: { value: string; precision: PostedAtPrecision };
  pay?: {
    min?: number;
    max?: number;
    currency?: string;
    period?: string;
    source: 'ats_field' | 'description';
  };
  descriptionHtml?: string;
  /** The main location, for when `locations` is a placeholder that can't be looked up. */
  primaryLocation?: string;
  /** Platform-specific handle for `Adapter.getJob` (e.g. a Workday posting path). */
  detailRef?: string;
  raw?: unknown;
}

export type Completeness = 'complete' | 'truncated' | 'unknown';

export interface ListResult {
  jobs: RawJob[];
  /** Total the ATS reported, when it reports one (e.g. Greenhouse `meta.total`). */
  reportedTotal?: number;
  /** Platform-specific completeness evidence (e.g. Ashby closing marker seen). */
  sawEndMarker?: boolean;
}

export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

/** Shared fetch context: rate-limited, retrying fetch plus helpers (implemented in M2). */
export interface FetchCtx {
  fetch(input: string, init?: RequestInit): Promise<Response>;
  cacheBust(url: string): string;
  robotsAllowed(url: string): Promise<boolean>;
  /** Resolves once no host is paused for throttling (at most one pause, 5 minutes). */
  waitForPauses(): Promise<void>;
  log: Logger;
}

/** A whole-board fetch. Any failed page throws, so a partial list never looks complete. */
export interface BoardFetchResult extends ListResult {
  /** Company or board name as the ATS reports it, when it does. */
  boardName?: string;
}

export interface Adapter {
  platform: Platform;
  fetchBoard(board: Board, ctx: FetchCtx): Promise<BoardFetchResult>;
  /** Fetch one posting's full detail, given the job's `detailRef` (or external id). Null: gone. */
  getJob?(board: Board, ref: string, ctx: FetchCtx): Promise<RawJob | null>;
  completeness(result: ListResult): Completeness;
}
