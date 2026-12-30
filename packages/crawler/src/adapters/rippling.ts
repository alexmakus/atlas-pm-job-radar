import { defaultCompleteness } from '../completeness.js';
import { getJson, getJsonIfFound } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

/** Rippling ATS: one call returns the whole board. No publish date exists. */
interface RpJob {
  uuid: string;
  name: string;
  url: string;
  workLocation?: { label?: string };
}
interface RpDetails {
  name?: string;
  url?: string;
  workLocations?: string[];
  description?: { company?: string; role?: string };
}

const API = 'https://api.rippling.com/platform/api/ats/v1/board';

export const rippling: Adapter = {
  platform: 'rippling',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const slug = encodeURIComponent(board.token);
    const data = await getJson<RpJob[]>(ctx, `${API}/${slug}/jobs`);
    if (!Array.isArray(data)) throw new Error(`unexpected Rippling response for ${board.token}`);
    // A job open in several places is listed once per location under the same uuid.
    const byId = new Map<string, RawJob>();
    for (const j of data) {
      const loc = j.workLocation?.label;
      const known = byId.get(j.uuid);
      if (known) {
        if (loc && !known.locations.includes(loc)) known.locations.push(loc);
      } else {
        byId.set(j.uuid, {
          externalId: j.uuid,
          title: j.name,
          url: j.url,
          locations: loc ? [loc] : [],
        });
      }
    }
    return { jobs: [...byId.values()], sawEndMarker: true };
  },
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const slug = encodeURIComponent(board.token);
    const url = `${API}/${slug}/jobs/${encodeURIComponent(id)}`;
    const data = await getJsonIfFound<RpDetails>(ctx, url);
    if (!data) return null;
    return {
      externalId: id,
      title: data.name ?? '',
      url: data.url ?? `https://ats.rippling.com/${slug}/jobs/${id}`,
      locations: data.workLocations ?? [],
      descriptionHtml: [data.description?.role, data.description?.company]
        .filter(Boolean)
        .join('<br>'),
    };
  },
  completeness: defaultCompleteness,
};
