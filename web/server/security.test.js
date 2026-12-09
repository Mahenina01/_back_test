import { afterEach, describe, expect, it } from 'vitest';
import {
  createAccessToken,
  hashPassword,
  readAccessToken,
  verifyPassword,
} from './security.js';

const originalJwtSecret = process.env.JWT_SECRET;

afterEach(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

describe('password hashing', () => {
  it('verifies the correct password without storing it as plain text', async () => {
    const hash = await hashPassword('safe-password-123');

    expect(hash).not.toContain('safe-password-123');
    await expect(verifyPassword('safe-password-123', hash)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', hash)).resolves.toBe(false);
  });
});

describe('access tokens', () => {
  it('accepts a signed token and rejects a modified one', () => {
    process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
    const token = createAccessToken({ id: 'user-id', email: 'user@example.com' });

    expect(readAccessToken(`Bearer ${token}`).sub).toBe('user-id');
    expect(readAccessToken(`Bearer ${token.slice(0, -1)}x`)).toBeNull();
  });

  it('rejects every non-canonical variant of the signature', () => {
    process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
    const token = createAccessToken({ id: 'user-id', email: 'user@example.com' });
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (const character of alphabet) {
      if (character === token.at(-1)) continue;
      expect(readAccessToken(`Bearer ${token.slice(0, -1)}${character}`)).toBeNull();
    }
  });
});
