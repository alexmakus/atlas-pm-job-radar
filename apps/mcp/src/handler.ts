import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  requireBearerAuth,
} from '@modelcontextprotocol/server';
import { createServer } from './server.js';
import { databaseFor, identify, type Settings } from './supabase.js';

const PATH = '/mcp';
const METADATA = '/.well-known/oauth-protected-resource';

/** Whether this member may make another request now. */
type Allow = (member: string) => Promise<boolean>;

const problem = (status: number, error: string, headers: HeadersInit = {}) =>
  Response.json({ error }, { status, headers });

/** Answers requests for the MCP server, and returns null for every other address. */
export function createHandler({ url, key }: { url: string | undefined; key: string | undefined }) {
  const supabase: Settings | null = url && key ? { url: new URL(url).origin, key } : null;
  const mcp = createMcpHandler(({ authInfo, requestInfo }) => {
    if (!supabase || !authInfo || !requestInfo) throw new Error('Not signed in');
    return createServer(databaseFor(supabase, authInfo.token), new URL(requestInfo.url).origin);
  });

  return async (request: Request, allow: Allow): Promise<Response | null> => {
    const { origin, pathname } = new URL(request.url);
    const isMetadata = pathname === METADATA || pathname === METADATA + PATH;
    if (pathname !== PATH && !isMetadata) return null;
    if (!supabase) return problem(503, 'The site was built without its Supabase settings');
    const resource = new URL(PATH, origin);

    // Tells an app where to send the member to sign in (RFC 9728).
    if (isMetadata) {
      return Response.json(
        {
          resource: resource.href,
          authorization_servers: [`${supabase.url}/auth/v1`],
          bearer_methods_supported: ['header'],
          scopes_supported: ['email'],
          resource_name: 'Atlas PM Job Radar',
        },
        { headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' } },
      );
    }

    const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resource);
    const gate = requireBearerAuth({
      resourceMetadataUrl,
      verifier: {
        async verifyAccessToken(token) {
          const { member, clientId, expiresAt } = await identify(supabase, token);
          return { token, clientId, expiresAt, scopes: [], extra: { member } };
        },
      },
    });
    const auth = await gate(request).catch((error: unknown) =>
      bearerAuthChallengeResponse(error, { resourceMetadataUrl }),
    );
    if (auth instanceof Response) return auth;

    if (!(await allow(String(auth.extra?.member)))) {
      return problem(429, 'Too many requests. Wait a minute.', { 'retry-after': '60' });
    }
    return mcp.fetch(request, { authInfo: auth });
  };
}
