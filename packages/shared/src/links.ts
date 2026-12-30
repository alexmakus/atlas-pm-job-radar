/** Posting addresses come from other sites, so only http(s) may become a link. */
export function webLink(value: string): string | null {
  return URL.canParse(value) && /^https?:$/.test(new URL(value).protocol) ? value : null;
}
