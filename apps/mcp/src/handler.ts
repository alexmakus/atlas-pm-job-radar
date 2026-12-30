import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  requireBearerAuth,
} from '@modelcontextprotocol/server';
import { politeFetch } from './posting.js';
import { createServer } from './server.js';
import { databaseFor, identify, type Settings } from './supabase.js';

const PATH = '/mcp';
const METADATA = '/.well-known/oauth-protected-resource';

interface Options {
  url: string | undefined;
  key: string | undefined;
  /** Tells job sites who is asking (SECURITY_PRIVACY §4). */
  contactUrl: string;
  /** Whether this address may make another request now. Asked before anyone is identified. */
  allowAddress(address: string): Promise<boolean>;
  /** Whether this member may make another request now. */
  allowMember(member: string): Promise<boolean>;
  /** Whether this member may have another posting read from this job site now. */
  allowMemberPosting(key: string): Promise<boolean>;
  /** Whether this job site may be asked for another posting now, whoever wants it. */
  allowJobSite(platform: string): Promise<boolean>;
}

/** Our answers are data, whatever a browser might guess from their content. */
function sealed(response: Response): Response {
  // A copy: the headers of an answer made elsewhere may be closed to changes.
  const copy = new Response(response.body, response);
  copy.headers.set('x-content-type-options', 'nosniff');
  return copy;
}

const problem = (status: number, error: string, headers: HeadersInit = {}) =>
  Response.json({ error }, { status, headers });

const tooMany = () => problem(429, 'Too many requests. Wait a minute.', { 'retry-after': '60' });

/** Answers requests for the MCP server, and returns null for every other address. */
export function createHandler(options: Options) {
  const { url, key, contactUrl, allowAddress, allowMember, allowMemberPosting, allowJobSite } =
    options;
  const supabase: Settings | null = url && key ? { url: new URL(url).origin, key } : null;
  const mcp = createMcpHandler(({ authInfo, requestInfo }) => {
    if (!supabase || !authInfo || !requestInfo) throw new Error('Not signed in');
    const member = String(authInfo.extra?.member);
    return createServer(
      databaseFor(supabase, authInfo.token),
      new URL(requestInfo.url).origin,
      // Made for each request: a Worker may not wait for another request's fetch.
      {
        ctx: politeFetch(contactUrl),
        allowMember: (platform) => allowMemberPosting(`${member}:${platform}`),
        allow: allowJobSite,
      },
    );
  });

  async function respond(request: Request): Promise<Response | null> {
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

    // Before the token is looked at: checking one costs a request to Supabase, and anyone can
    // send something that looks like one. Cloudflare sets the header; a caller can't.
    if (!(await allowAddress(request.headers.get('cf-connecting-ip') ?? 'unknown'))) {
      return tooMany();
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

    if (!(await allowMember(String(auth.extra?.member)))) return tooMany();
    return mcp.fetch(request, { authInfo: auth });
  }

  return async (request: Request): Promise<Response | null> => {
    const response = await respond(request);
    return response && sealed(response);
  };
}
