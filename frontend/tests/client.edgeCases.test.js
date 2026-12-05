import { afterEach, expect, test, vi } from 'vitest';
import { api } from '../src/api/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('sends a PUT request with a JSON body', async () => {
  const payload = { name: 'Updated resource' };

  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => payload,
  });

  vi.stubGlobal('fetch', fetchMock);

  expect(await api.put('/resource/1', payload))
    .toEqual(payload);

  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    '/api/resource/1',
    {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
});

test.each([null, {}, { error: '' }])(
  'provides a fallback error message for response %j',
  async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => data,
    }));

    await expect(api.get('/resource')).rejects.toMatchObject({
      message: 'Request failed (500)',
      status: 500,
      code: undefined,
    });
  },
);

test('handles non-JSON error responses', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError('Invalid JSON');
    },
  }));

  await expect(api.get('/resource')).rejects.toMatchObject({
    message: 'Request failed (502)',
    status: 502,
    code: undefined,
  });
});