import { describe, expect, it } from 'vitest';
import { answersAsSent, linkErrorMessage, returnAddress, signInErrorMessage } from './auth.js';
import { createSupabase } from './supabase.js';

describe('signInErrorMessage', () => {
  it('says nothing about invites, whatever went wrong', () => {
    const codes = ['over_email_send_rate_limit', 'validation_failed', 'other', undefined];
    for (const code of [...codes, 'otp_disabled', 'user_not_found', 'signup_disabled']) {
      expect(signInErrorMessage(code)).not.toMatch(/invite|member/i);
    }
  });

  it('tells a busy service and a mistyped address apart', () => {
    expect(signInErrorMessage('over_email_send_rate_limit')).toContain('Too many');
    expect(signInErrorMessage('email_address_invalid')).toContain('valid email address');
  });
});

describe('answersAsSent', () => {
  it('hides whether an address has an invite, or has used it', () => {
    for (const code of ['otp_disabled', 'user_not_found', 'signup_disabled']) {
      expect(answersAsSent(code)).toBe(true);
    }
  });

  it('still reports failures that say nothing about the address', () => {
    for (const code of ['over_email_send_rate_limit', 'validation_failed', 'other', undefined]) {
      expect(answersAsSent(code)).toBe(false);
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
