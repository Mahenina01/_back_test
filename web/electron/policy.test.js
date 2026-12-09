import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { isAllowedCloudUrl, isPrivateUrl } = require('./policy.cjs');

describe('liste blanche de navigation du logiciel Desktop', () => {
  it('limite le Cloud à son origine', () => {
    const origin = 'https://cloud.example.org';
    expect(isAllowedCloudUrl('https://cloud.example.org/dashboard', origin)).toBe(true);
    expect(isAllowedCloudUrl('http://cloud.example.org/', origin)).toBe(false);
    expect(isAllowedCloudUrl('https://cloud.example.org.evil.com/', origin)).toBe(false);
    expect(isAllowedCloudUrl('https://user:pw@cloud.example.org/', origin)).toBe(false);
    expect(isAllowedCloudUrl('javascript:alert(1)', origin)).toBe(false);
  });
  it('n’autorise le portail et les modules que sur le réseau local', () => {
    expect(isPrivateUrl('http://192.168.4.1/')).toBe(true);
    expect(isPrivateUrl('ws://10.0.0.7:81/')).toBe(true);
    expect(isPrivateUrl('http://couveuse.local/api/state')).toBe(true);
    expect(isPrivateUrl('http://8.8.8.8/')).toBe(false);
    expect(isPrivateUrl('https://192.168.4.1/')).toBe(false);
    expect(isPrivateUrl('file:///etc/passwd')).toBe(false);
    expect(isPrivateUrl('http://172.32.0.1/')).toBe(false);
  });
});
