import type { Session } from '@supabase/supabase-js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import type { AuthClient } from './auth.js';

afterEach(cleanup);

const SESSION = { user: { email: 'member@example.com' } } as Session;

function fakeAuth(initial: Session | null) {
  let notify: (session: Session | null) => void = () => undefined;
  const signInWithOtp = vi.fn().mockResolvedValue({ data: {}, error: null });
  const signOut = vi.fn().mockImplementation(() => {
    notify(null);
    return Promise.resolve({ error: null });
  });
  const auth = {
    signInWithOtp,
    signOut,
    onAuthStateChange: (callback: (event: string, session: Session | null) => void) => {
      notify = (session) => callback('CHANGED', session);
      callback('INITIAL_SESSION', initial);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    },
  } as unknown as AuthClient;
  return { auth, signInWithOtp, signOut };
}

async function requestLink(email: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
  });
}

describe('App', () => {
  it('still renders without Supabase settings', () => {
    render(<App auth={null} />);
    expect(screen.getByRole('heading', { name: 'Atlas PM Job Radar' })).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('sends a link without ever creating an account', async () => {
    const { auth, signInWithOtp } = fakeAuth(null);
    render(<App auth={auth} />);
    await requestLink(' member@example.com ');
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'member@example.com',
      options: { shouldCreateUser: false, emailRedirectTo: window.location.href },
    });
    const heading = screen.getByRole('heading', { name: 'Check your email' });
    expect(document.activeElement).toBe(heading);
  });

  it('tells someone without an invite why they cannot sign in', async () => {
    const { auth, signInWithOtp } = fakeAuth(null);
    signInWithOtp.mockResolvedValue({ data: {}, error: { code: 'otp_disabled' } });
    render(<App auth={auth} />);
    await requestLink('stranger@example.com');
    expect(screen.getByRole('alert').textContent).toContain("doesn't have an invite");
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('shows why an email link failed', () => {
    render(<App auth={fakeAuth(null).auth} linkError="That link has expired." />);
    expect(screen.getByRole('alert').textContent).toBe('That link has expired.');
  });

  it('signs out on this device', async () => {
    const { auth, signOut } = fakeAuth(SESSION);
    render(<App auth={auth} />);
    expect(screen.getByText('member@example.com')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('says so when signing out fails', async () => {
    const { auth, signOut } = fakeAuth(SESSION);
    signOut.mockResolvedValue({ error: { code: 'unexpected_failure' } });
    render(<App auth={auth} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    });
    expect(screen.getByRole('alert').textContent).toContain("couldn't sign you out");
  });
});
