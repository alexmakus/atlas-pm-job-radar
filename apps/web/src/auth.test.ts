import { describe, expect, it } from 'vitest';
import { linkErrorMessage, returnAddress, signInErrorMessage } from './auth.js';
import { createSupabase } from './supabase.js';

describe('signInErrorMessage', () => {
  it('tells people without an invite that the site is invite-only', () => {
    expect(signInErrorMessage('otp_disabled')).toContain('invite-only');
  });

  it('points invited people who have not opened their invite to that email', () => {
    expect(signInErrorMessage('signup_disabled')).toContain("hasn't been accepted yet");
  });

  it('does not blame a missing invite for other failures', () => {
    for (const code of ['over_email_send_rate_limit', 'validation_failed', 'other', undefined]) {
      expect(signInErrorMessage(code)).not.toContain('invite');
    }
  });
});

describe('linkErrorMessage', () => {
  it('explains an expired or used link', () => {
    expect(linkErrorMessage('#error=access_denied&error_code=otp_expired')).toContain('expired');
  });

  it('is silent for a working link or no hash', () => {
    expect(linkErrorMessage('')).toBeNull();
    expect(linkErrorMessage('#access_token=a&refresh_token=b&type=magiclink')).toBeNull();
  });
});

describe('returnAddress', () => {
  it('keeps the page and its search but drops the hash', () => {
    expect(returnAddress('https://radar.example/roles/7?level=vp#error=x')).toBe(
      'https://radar.example/roles/7?level=vp',
    );
  });
});

describe('createSupabase', () => {
  it('returns null when a setting is missing', () => {
    expect(createSupabase(undefined, undefined)).toBeNull();
    expect(createSupabase('https://project.example', '')).toBeNull();
  });
});
