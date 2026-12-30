import { execFileSync } from 'node:child_process';

/** The local Supabase. Never production: its addresses and keys come from the local tool. */
export const stack = readStack();

function readStack() {
  const text = execFileSync('supabase', ['status', '-o', 'env'], {
    cwd: new URL('../../..', import.meta.url),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const value = (name: string) => {
    const found = new RegExp(`^${name}="?([^"\n]+)`, 'm').exec(text)?.[1];
    if (!found) throw new Error(`Start the local Supabase first: "supabase status" has no ${name}`);
    return found;
  };
  const urls = { API_URL: value('API_URL'), MAILPIT_URL: value('MAILPIT_URL') };
  for (const url of Object.values(urls)) {
    if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
      throw new Error('These tests only run against a Supabase on this computer');
    }
  }
  return { ...urls, ANON_KEY: value('ANON_KEY'), SERVICE_ROLE_KEY: value('SERVICE_ROLE_KEY') };
}

/** Runs SQL inside the local database's container, and returns the bare values. */
export function sql(text: string): string {
  return execFileSync(
    'docker',
    [
      ...['exec', '-i', 'supabase_db_atlas-pm-job-radar'],
      ...['psql', '-U', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    ],
    { input: text, encoding: 'utf8' },
  ).trim();
}

async function admin(path: string, body: object): Promise<Record<string, unknown>> {
  const response = await fetch(`${stack.API_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: stack.SERVICE_ROLE_KEY,
      authorization: `Bearer ${stack.SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return (await response.json()) as Record<string, unknown>;
}

export const invite = (email: string) => admin('invite', { email });

/** A sign-in link without the email, for tests that aren't about signing in. */
export async function signInLink(email: string): Promise<string> {
  await admin('admin/users', { email, email_confirm: true });
  const { action_link } = await admin('admin/generate_link', { type: 'magiclink', email });
  return String(action_link);
}

interface Mail {
  messages: Array<{ ID: string }>;
}

/** How many emails this address has had. Gives one that is on its way a moment to arrive. */
export async function mailCount(email: string): Promise<number> {
  const search = `${stack.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`;
  await new Promise((done) => setTimeout(done, 1000));
  const { messages } = (await (await fetch(search)).json()) as Mail;
  return messages.length;
}

/** The link in the newest email to this address, once there are `count` of them. */
export async function emailedLink(email: string, count: number): Promise<string> {
  const search = `${stack.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`;
  for (let tries = 0; tries < 50; tries++) {
    const { messages } = (await (await fetch(search)).json()) as Mail;
    if (messages.length >= count) {
      const url = `${stack.MAILPIT_URL}/api/v1/message/${messages[0]?.ID}`;
      const { Text } = (await (await fetch(url)).json()) as { Text: string };
      const link = /https?:\/\/\S+\/auth\/v1\/verify[^\s)]+/.exec(Text)?.[0];
      if (!link) throw new Error('The email has no link');
      return link;
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error('The email did not arrive');
}

/** Takes away everything these tests made, and nothing else. */
export async function cleanUp() {
  sql(`
    delete from public.crawl_runs where id in (
      select br.run_id from public.board_runs br
      join public.boards b on b.id = br.board_id
      join public.companies c on c.id = b.company_id
      where c.slug like 'zz-e2e-%');
    delete from public.companies where slug like 'zz-e2e-%';
    delete from auth.users where email like 'e2e-%@example.com';
    delete from auth.oauth_clients where client_name like 'Example AI %';
  `);
  const query = encodeURIComponent('to:"e2e-"');
  await fetch(`${stack.MAILPIT_URL}/api/v1/search?query=${query}`, { method: 'DELETE' });
}
