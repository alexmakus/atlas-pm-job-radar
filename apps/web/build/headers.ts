/**
 * The headers Cloudflare sends with every file of the site (`_headers` in the build). The
 * browser may talk to the site and to our own Supabase project, and to nothing else. A build
 * that wasn't told the project (it shows "not configured") allows any Supabase project.
 */
export function siteHeaders(database: string | undefined): string {
  const connect = database ?? 'https://*.supabase.co';
  const policy = [
    "default-src 'self'",
    `connect-src 'self' ${connect}`,
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  const headers = [
    `Content-Security-Policy: ${policy.join('; ')}`,
    // Browsers heed this over HTTPS only, so it changes nothing on a developer's computer.
    'Strict-Transport-Security: max-age=31536000',
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: camera=(), microphone=(), geolocation=()',
    'X-Robots-Tag: noindex, nofollow',
  ];
  return `/*\n${headers.map((header) => `  ${header}\n`).join('')}`;
}

/** Reads the rules for every address (`/*`) back out of a `_headers` file. */
export function parseSiteHeaders(file: string): Array<[name: string, value: string]> {
  const found: Array<[string, string]> = [];
  let everywhere = false;
  for (const line of file.split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      everywhere = line.trim() === '/*';
      continue;
    }
    const colon = line.indexOf(':');
    if (everywhere && colon > 0)
      found.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return found;
}
