import type { Session } from '@supabase/auth-js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import type { AuthClient } from './auth.js';
import { fakeApi, fakeBrowser, fakeOAuth } from './testing.js';

beforeEach(() => {
  fakeBrowser();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

const api = fakeApi();
const SESSION = { user: { email: 'member@example.com' } } as Session;

/** Pass undefined for a Supabase that hasn't answered yet. */
function fakeAuth(initial: Session | null | undefined) {
  let notify: (session: Session | null) => void = () => undefined;
  const signInWithOtp = vi.fn().mockResolvedValue({ data: {}, error: null });
  const signOut = vi.fn().mockImplementation(() => {
    notify(null);
    return Promise.resolve({ error: null });
  });
  const auth = {
    oauth: fakeOAuth(),
    signInWithOtp,
    signOut,
    onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
      notify = (session) => callback('CHANGED', session);
      if (initial !== undefined) callback('INITIAL_SESSION', initial);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    },
  } as unknown as AuthClient;
  return { auth, signInWithOtp, signOut, notify: (s: Session | null) => notify(s) };
}

async function requestLink(email: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
  });
}

describe('App', () => {
  it('still renders without Supabase settings', () => {
    render(<App backend={null} />);
    expect(screen.getByRole('heading', { name: 'Atlas PM Job Radar' })).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('sends a link without ever creating an account', async () => {
    const { auth, signInWithOtp } = fakeAuth(null);
    render(<App backend={{ auth, api }} />);
    await requestLink(' member@example.com ');
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'member@example.com',
      options: { shouldCreateUser: false, emailRedirectTo: window.location.href },
    });
    const heading = screen.getByRole('heading', { name: 'Check your email' });
    expect(document.activeElement).toBe(heading);
  });

  it("doesn't tell a visitor whether an address has an invite", async () => {
    const answers: string[] = [];
    // A member, no invite, and an invite that was never opened.
    for (const error of [null, { code: 'otp_disabled' }, { code: 'signup_disabled' }]) {
      const { auth, signInWithOtp } = fakeAuth(null);
      signInWithOtp.mockResolvedValue({ data: {}, error });
      render(<App backend={{ auth, api }} />);
      await requestLink('someone@example.com');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Check your email' }),
      );
      answers.push(document.body.innerHTML);
      cleanup();
    }
    expect(answers[0]).toContain('has an invite, a sign-in link is on its way');
    expect(answers[0]).toContain('use the link in it first');
    expect(answers[1]).toBe(answers[0]);
    expect(answers[2]).toBe(answers[0]);
  });

  it('says so when the link could not be sent for another reason', async () => {
    const { auth, signInWithOtp } = fakeAuth(null);
    signInWithOtp.mockResolvedValue({ data: {}, error: { code: 'over_email_send_rate_limit' } });
    render(<App backend={{ auth, api }} />);
    await requestLink('member@example.com');
    expect(screen.getByRole('alert').textContent).toContain('Too many sign-in emails');
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('shows why an email link failed', () => {
    render(<App backend={{ auth: fakeAuth(null).auth, api }} linkError="That link has expired." />);
    expect(screen.getByRole('alert').textContent).toBe('That link has expired.');
  });

  it('leaves a sign-in link alone until Supabase has read it, then keeps the filters', async () => {
    const link = '/account?level=senior,director&pay=175000#access_token=a&type=magiclink';
    window.history.replaceState(null, '', link);
    const { auth, notify } = fakeAuth(undefined);
    render(<App backend={{ auth, api }} />);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
    expect(window.location.hash).toBe('#access_token=a&type=magiclink');

    // Supabase clears the hash like this, which leaves a bare "#".
    window.location.hash = '';
    act(() => notify(SESSION));
    await screen.findByRole('heading', { name: 'Account' });
    expect(window.location.href.replace(window.location.origin, '')).toBe(
      '/account?level=senior,director&pay=175000',
    );
  });

  it('signs out on this device', async () => {
    const { auth, signOut } = fakeAuth(SESSION);
    window.history.replaceState(null, '', '/account');
    render(<App backend={{ auth, api }} />);
    expect(await screen.findByText('member@example.com')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('says so when signing out fails', async () => {
    const { auth, signOut } = fakeAuth(SESSION);
    signOut.mockResolvedValue({ error: { code: 'unexpected_failure' } });
    window.history.replaceState(null, '', '/account');
    render(<App backend={{ auth, api }} />);
    const button = await screen.findByRole('button', { name: 'Sign out' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(screen.getByRole('alert').textContent).toContain("couldn't sign you out");
  });
});
