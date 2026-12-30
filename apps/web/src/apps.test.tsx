import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaveFor, returnsTo } from './apps.js';
import { fakeOAuth, open } from './testing.js';

afterEach(cleanup);

const REQUEST = {
  authorization_id: 'r1',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  client: { id: 'c1', name: 'Claude' },
};
const GRANT = { client: { id: 'c1', name: 'Claude' }, scopes: [], granted_at: '2020-03-05T12:00Z' };
const ok = (data: unknown) => vi.fn(async () => ({ data, error: null }) as never);
const failed = (code: string) => vi.fn(async () => ({ data: null, error: { code } }) as never);

describe('connecting an app (MCP-6)', () => {
  it('says who asks, for what, and where the answer goes', async () => {
    const getAuthorizationDetails = ok(REQUEST);
    open('/oauth/consent?authorization_id=r1', undefined, {
      oauth: fakeOAuth({ getAuthorizationDetails }),
    });
    await screen.findByRole('button', { name: 'Allow' });
    expect(getAuthorizationDetails).toHaveBeenCalledWith('r1');
    const text = screen.getByRole('main').textContent;
    expect(text).toContain('Claude wants to search Job Radar as member@example.com.');
    expect(text).toContain('Your answer goes to claude.ai.');
  });

  it('answers once, and says when that failed', async () => {
    const denyAuthorization = failed('unexpected_failure');
    open('/oauth/consent?authorization_id=r1', undefined, {
      oauth: fakeOAuth({ getAuthorizationDetails: ok(REQUEST), denyAuthorization }),
    });
    fireEvent.click(await screen.findByRole('button', { name: "Don't allow" }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain("didn't work"));
    expect(denyAuthorization).toHaveBeenCalledExactlyOnceWith('r1', { skipBrowserRedirect: true });
  });

  it.each(['/oauth/consent', '/oauth/consent?authorization_id=old'])(
    'explains a request that is gone: %s',
    async (address) => {
      const getAuthorizationDetails = failed('oauth_authorization_not_found');
      open(address, undefined, { oauth: fakeOAuth({ getAuthorizationDetails }) });
      await screen.findByRole('heading', { name: "This request doesn't work any more" });
    },
  );

  it('names the place an answer goes to', () => {
    expect(returnsTo('https://chatgpt.com/connector/oauth/x')).toBe('chatgpt.com');
    expect(returnsTo('http://127.0.0.1:4100/callback')).toBe('an app on this device');
    expect(returnsTo('cursor://anysphere/callback')).toBe('the cursor app on this device');
  });

  it('never goes to an address that runs a script', () => {
    for (const address of ['javascript:alert(1)', 'data:text/html,x', 'JavaScript:alert(1)']) {
      expect(() => leaveFor(address)).toThrow('Not an address');
    }
  });
});

describe('connected apps on the account page', () => {
  it('stays hidden while Supabase has them switched off', async () => {
    const listGrants = failed('feature_disabled');
    open('/account', undefined, { oauth: fakeOAuth({ listGrants }) });
    await screen.findByRole('heading', { name: 'Privacy' });
    await waitFor(() => expect(listGrants).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Connect your AI' })).toBeNull();
  });

  it('gives the address, and disconnects an app', async () => {
    const listGrants = vi
      .fn()
      .mockResolvedValueOnce({ data: [GRANT], error: null })
      .mockResolvedValue({ data: [], error: null });
    const revokeGrant = ok({});
    open('/account', undefined, { oauth: fakeOAuth({ listGrants, revokeGrant }) });
    await screen.findByText(`${window.location.origin}/mcp`);
    expect(screen.getByText('Connected Mar 5, 2020')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Claude' }));
    await waitFor(() => expect(screen.queryByText('Claude')).toBeNull());
    expect(revokeGrant).toHaveBeenCalledWith({ clientId: 'c1' });
  });

  it('says when an app is still connected', async () => {
    const oauth = fakeOAuth({ listGrants: ok([GRANT]), revokeGrant: failed('unexpected_failure') });
    open('/account', undefined, { oauth });
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    await screen.findByText(/couldn't disconnect/);
    expect(screen.getByText('Claude')).toBeTruthy();
  });
});
