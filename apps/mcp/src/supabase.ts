import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';

export interface Settings {
  url: string;
  /** The publishable key. There is no secret key here: the database sees the member. */
  key: string;
}

export interface Caller {
  token: string;
  member: string;
  clientId: string;
  /** In seconds. */
  expiresAt: number;
}

/** The database's code for a filter or cursor it doesn't accept. Its message is ours. */
const BAD_INPUT = '22023';

/** Something the AI can put right, said in words for it. */
export class BadInput extends Error {}

const invalid = (why: string) => new OAuthError(OAuthErrorCode.InvalidToken, why);

function readClaims(token: string): Record<string, unknown> {
  try {
    const part = (token.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/');
    const claims: unknown = JSON.parse(atob(part));
    if (typeof claims === 'object' && claims !== null) return claims as Record<string, unknown>;
  } catch {
    // Not one of ours.
  }
  throw invalid('Not a valid token');
}

/**
 * Finds out who a token belongs to. Supabase is asked each time, not only the signature
 * checked, so that disconnecting an app or removing a member works from the next request.
 */
export async function identify({ url, key }: Settings, token: string): Promise<Caller> {
  // Unverified until Supabase has accepted the token below.
  const { client_id: clientId, exp: expiresAt } = readClaims(token);
  // A member's own session can do more than an app may, so it doesn't belong here.
  if (typeof clientId !== 'string' || typeof expiresAt !== 'number') {
    throw invalid('Not a token for a connected app');
  }
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, authorization: `Bearer ${token}` },
  });
  // 403 is how Supabase reports a session that has ended.
  if (response.status === 401 || response.status === 403) throw invalid('Sign in again');
  if (!response.ok) throw new Error(`Supabase Auth answered ${response.status}`);
  const { id } = (await response.json().catch(() => ({}))) as { id?: unknown };
  // Limits are counted by member, so an answer without one is no answer.
  if (typeof id !== 'string' || !id) throw new Error('Supabase Auth named no member');
  return { token, member: id, clientId, expiresAt };
}

export type Call = (name: string, args: object) => Promise<unknown>;

/** Calls database functions as the member. The database decides which ones an app may use. */
export const databaseFor =
  ({ url, key }: Settings, token: string): Call =>
  async (name, args) => {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: key,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    if (response.ok) return response.json();
    const error = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    if (error.code === BAD_INPUT && error.message) throw new BadInput(error.message);
    throw new Error(`${name} answered ${response.status} ${error.code ?? ''}`);
  };
