import type { SupabaseClient } from '@supabase/supabase-js';

/** The parts of Supabase Auth the app uses, so tests can pass a fake. */
export type AuthClient = Pick<
  SupabaseClient['auth'],
  'signInWithOtp' | 'signOut' | 'onAuthStateChange'
>;

const NOT_INVITED = new Set(['otp_disabled', 'user_not_found']);
const TOO_MANY = new Set(['over_email_send_rate_limit', 'over_request_rate_limit']);
const BAD_EMAIL = new Set(['validation_failed', 'email_address_invalid']);

/** Plain-language message for a failed request for a sign-in link. */
export function signInErrorMessage(code: string | undefined): string {
  if (code && NOT_INVITED.has(code)) {
    return "This email address doesn't have an invite. Atlas PM Job Radar is invite-only: check that you used the address your invite was sent to, or ask the person who runs it for one.";
  }
  // The address was invited, but until the invite link is opened Supabase counts a
  // sign-in as finishing sign-up, which is off.
  if (code === 'signup_disabled') {
    return "Your invite hasn't been accepted yet. Open the link in your invite email to sign in the first time. If that link has expired, ask the person who invited you to send a new one.";
  }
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
