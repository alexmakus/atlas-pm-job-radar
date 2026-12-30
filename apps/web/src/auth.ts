import type { Supabase } from './supabase.js';

/** The parts of Supabase Auth the app uses, so tests can pass a fake. */
export type AuthClient = Pick<
  Supabase['auth'],
  'signInWithOtp' | 'signOut' | 'onAuthStateChange' | 'oauth'
>;

/**
 * No invite, or an invite whose link was never opened (until then Supabase counts a sign-in
 * as finishing sign-up, which is off).
 */
const NO_LINK_SENT = new Set(['otp_disabled', 'user_not_found', 'signup_disabled']);
const TOO_MANY = new Set(['over_email_send_rate_limit', 'over_request_rate_limit']);
const BAD_EMAIL = new Set(['validation_failed', 'email_address_invalid']);

/**
 * Whether to answer as if the link was sent. Someone who isn't signed in must not learn
 * from this page whether an address belongs to a member, so a member, an address with an
 * unopened invite and an address without one all get the same answer.
 */
export function answersAsSent(code: string | undefined): boolean {
  return code !== undefined && NO_LINK_SENT.has(code);
}

/**
 * Plain-language message for a failed request for a sign-in link. Only for failures that say
 * nothing about the address: the others are answered as sent (`answersAsSent`).
 */
export function signInErrorMessage(code: string | undefined): string {
  if (code && TOO_MANY.has(code)) {
    return 'Too many sign-in emails were requested. Wait a few minutes, then try again.';
  }
  if (code && BAD_EMAIL.has(code)) {
    return "That doesn't look like a valid email address. Check it and try again.";
  }
  return "We couldn't send the sign-in link. Try again in a few minutes.";
}

/**
 * Message for an email link that Supabase refused. It reports the reason in the
 * address's hash. Read it before creating the client, which may clear the hash.
 */
export function linkErrorMessage(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('error') && !params.has('error_code')) return null;
  if (params.get('error_code') === 'otp_expired') {
    return 'That link has expired or was already used. Enter your email to get a new one.';
  }
  return "That sign-in link didn't work. Enter your email to get a new one.";
}

/** The page a sign-in link returns to: the current one, without any hash. */
export function returnAddress(href: string): string {
  const url = new URL(href);
  url.hash = '';
  return url.toString();
}
