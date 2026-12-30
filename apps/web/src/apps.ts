import type { AuthClient } from './auth.js';

/** An AI app that a member lets search for them (ADR-0009). */
export interface ConnectedApp {
  id: string;
  /** What the app calls itself. Anyone can register an app under any name. */
  name: string;
  since: string;
}

export interface ConnectionRequest {
  name: string;
  returnsTo: string;
}

/** The address a member gives to their AI app. */
export const serverAddress = () => `${window.location.origin}/mcp`;

const nameOf = (client: { name?: string }) => client.name?.trim() || 'An app without a name';

/** Null while connecting apps is switched off in Supabase. */
export async function listApps(auth: AuthClient): Promise<ConnectedApp[] | null> {
  const { data, error } = await auth.oauth.listGrants();
  if (error?.code === 'feature_disabled') return null;
  if (error) throw error;
  return data.map(({ client, granted_at }) => ({
    id: client.id,
    name: nameOf(client),
    since: granted_at,
  }));
}

export async function disconnectApp(auth: AuthClient, id: string): Promise<void> {
  const { error } = await auth.oauth.revokeGrant({ clientId: id });
  if (error) throw error;
}

/** What an app asks for, or the address to go on to when the member already agreed to it. */
export async function readRequest(
  auth: AuthClient,
  id: string,
): Promise<ConnectionRequest | { next: string }> {
  const { data, error } = await auth.oauth.getAuthorizationDetails(id);
  if (error) throw error;
  if ('redirect_url' in data) return { next: data.redirect_url };
  return { name: nameOf(data.client), returnsTo: returnsTo(data.redirect_uri) };
}

/** Returns the address that takes the answer back to the app. */
export async function answerRequest(auth: AuthClient, id: string, allow: boolean) {
  const options = { skipBrowserRedirect: true };
  const { data, error } = await (allow
    ? auth.oauth.approveAuthorization(id, options)
    : auth.oauth.denyAuthorization(id, options));
  if (error) throw error;
  return data.redirect_url;
}

/** Where the answer goes. Unlike the name, an app can't make this up. */
export function returnsTo(address: string): string {
  const { protocol, hostname, host } = new URL(address);
  if (!/^https?:$/.test(protocol)) return `the ${protocol.slice(0, -1)} app on this device`;
  if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return 'an app on this device';
  return host;
}

/** Apps on a device have addresses of their own (`cursor:`), but none may run as a script. */
export function leaveFor(address: string) {
  if (/^(javascript|data|blob|vbscript):$/.test(new URL(address).protocol)) {
    throw new Error('Not an address to go to');
  }
  window.location.assign(address);
}
