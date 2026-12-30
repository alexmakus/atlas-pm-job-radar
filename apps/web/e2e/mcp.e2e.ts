import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
} from '@modelcontextprotocol/client';
import { expect, test } from '@playwright/test';
import { signInLink, stack } from './stack.js';

// The Worker as Cloudflare runs it. Supabase sends members to the site on its own port.
const SERVER = 'http://127.0.0.1:8787/mcp';
const CALLBACK = 'http://127.0.0.1:9797/callback';

/** Remembers in memory what an AI app would keep, and where it would send the member. */
function fakeApp(name: string) {
  const kept: { client?: unknown; tokens?: { access_token: string }; verifier?: string } = {};
  const visits: URL[] = [];
  const provider = {
    redirectUrl: CALLBACK,
    clientMetadata: {
      client_name: name,
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    clientInformation: () => kept.client,
    saveClientInformation: (client: unknown) => void (kept.client = client),
    tokens: () => kept.tokens,
    saveTokens: (tokens: { access_token: string }) => void (kept.tokens = tokens),
    saveCodeVerifier: (verifier: string) => void (kept.verifier = verifier),
    codeVerifier: () => kept.verifier ?? '',
    redirectToAuthorization: (url: URL) => void visits.push(url),
  } as unknown as OAuthClientProvider;
  const transport = () =>
    new StreamableHTTPClientTransport(new URL(SERVER), { authProvider: provider });
  return { kept, visits, transport, client: () => new Client({ name, version: '1' }) };
}

test('a member connects an AI app, which can only search (MCP-2, 3, 5, 6)', async ({ page }, {
  project,
}) => {
  const email = `e2e-ai-${project.name}@example.com`;
  const name = `Example AI ${project.name}`;
  await page.goto(await signInLink(email));
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();

  // The app is refused, finds out where to sign in, registers and sends the member there.
  const app = fakeApp(name);
  const first = app.transport();
  await expect(app.client().connect(first)).rejects.toThrow(UnauthorizedError);
  await page.goto(String(app.visits[0]));
  await expect(page.getByRole('heading', { name: 'Connect an AI app' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(
    `${name} wants to search Job Radar as ${email}`,
  );
  await page.route(`${CALLBACK}*`, (route) => route.fulfill({ body: 'Back in the app' }));
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await page.waitForURL(`${CALLBACK}*`);
  await first.finishAuth(new URL(page.url()).searchParams);

  const client = app.client();
  await client.connect(app.transport());
  const use = async (tool: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({ name: tool, arguments: args });
    const [text] = content;
    if (isError || text?.type !== 'text') throw new Error(JSON.stringify(content));
    return JSON.parse(text.text);
  };

  const all = await use('search_roles', { limit: 50 });
  expect(all.total).toBe(73);
  const rest = await use('search_roles', { limit: 50, cursor: all.next_cursor });
  expect(all.roles.length + rest.roles.length).toBe(73);
  const { roles } = await use('search_roles', { q: 'lending', level: ['director'] });
  expect(roles).toHaveLength(1);
  const role = await use('get_role', { id: roles[0].id });
  expect(role).toMatchObject({ status: 'open', employer_text: 'Lead the lending team.' });
  // Not a real posting, so the database is asked but no job site is.
  await expect(use('get_posting', { id: 999_999_999 })).rejects.toThrow('There is no open role');
  const { companies } = await use('find_companies', { name: 'alder' });
  expect(companies[0]).toMatchObject({ slug: 'zz-e2e-alder' });
  expect((await use('count_roles', { company: ['zz-e2e-alder'] })).level.director).toBe(1);

  // A daily check asks only for what is new since the last one.
  const soon = new Date(Date.now() + 60_000).toISOString();
  expect((await use('search_roles', { first_seen_since: soon })).total).toBe(0);
  expect((await use('search_roles', { first_seen_since: '2020-01-01' })).total).toBe(73);

  // Days later the token has expired: the app gets a new one without asking the member.
  const visits = app.visits.length;
  if (app.kept.tokens) app.kept.tokens.access_token = 'expired';
  const later = app.client();
  await later.connect(app.transport());
  expect((await later.listTools()).tools).toHaveLength(5);
  expect(app.visits).toHaveLength(visits);

  // The app's token goes no further when it is used on the database directly.
  const token = app.kept.tokens?.access_token ?? '';
  const direct = (path: string, init: RequestInit = {}) =>
    fetch(`${stack.API_URL}${path}`, {
      ...init,
      headers: {
        apikey: stack.ANON_KEY,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
    });
  const post = { method: 'POST', body: JSON.stringify({ name: 'x' }) };
  expect((await direct('/rest/v1/members?select=*')).status).toBe(403);
  expect((await direct('/rest/v1/saved_searches', post)).status).toBe(403);
  expect((await direct('/rest/v1/rpc/is_admin', { ...post, body: '{}' })).status).toBe(403);
  const change = { method: 'PUT', body: JSON.stringify({ email: 'e2e-other@example.com' }) };
  expect((await direct('/auth/v1/user', change)).status).toBe(403);

  // Disconnecting works from the next request.
  await page.goto('/account');
  await page.getByRole('button', { name: `Disconnect ${name}` }).click();
  await expect(page.getByRole('list', { name: 'Connected apps' })).toBeHidden();
  const refused = await fetch(SERVER, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(refused.status).toBe(401);
});

test('a member refuses an AI app (MCP-6)', async ({ page }, { project }) => {
  await page.goto(await signInLink(`e2e-ai-no-${project.name}@example.com`));
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();
  const app = fakeApp(`Example AI refused ${project.name}`);
  await expect(app.client().connect(app.transport())).rejects.toThrow(UnauthorizedError);
  await page.goto(String(app.visits[0]));
  await page.route(`${CALLBACK}*`, (route) => route.fulfill({ body: 'Back in the app' }));
  await page.getByRole('button', { name: "Don't allow" }).click();
  await page.waitForURL(`${CALLBACK}*error=access_denied*`);
});

test("the member's own session is refused (MCP-5)", async ({ page }, { project }) => {
  await page.goto(await signInLink(`e2e-ai-own-${project.name}@example.com`));
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();
  const own = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) ?? '';
    return (JSON.parse(localStorage.getItem(key) ?? '{}') as { access_token: string }).access_token;
  });
  const refused = await fetch(SERVER, {
    method: 'POST',
    headers: { authorization: `Bearer ${own}` },
  });
  expect(refused.status).toBe(401);
});

test('the Worker still serves the site', async ({ request }) => {
  for (const path of ['/', '/roles/1', '/account']) {
    const response = await request.get(new URL(path, SERVER).href, {
      headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' },
    });
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toContain('<div id="root">');
    expect(response.headers()['content-security-policy'], path).toContain("default-src 'self'");
  }
});
