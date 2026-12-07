import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/index.js';

const originalDatabaseUrl = process.env.DATABASE_URL;

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body = '') {
      this.body = body;
    },
  };
}

afterEach(() => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  vi.restoreAllMocks();
});

describe('API health endpoint', () => {
  it('reports the missing database configuration instead of a success-shaped response', async () => {
    delete process.env.DATABASE_URL;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = createResponse();

    await handler(
      { method: 'GET', url: '/api?path=health', headers: {} },
      response,
    );

    expect(response.statusCode).toBe(503);
    expect(JSON.parse(response.body)).toEqual({
      detail: 'DATABASE_URL n’est pas configurée.',
    });
  });
});
