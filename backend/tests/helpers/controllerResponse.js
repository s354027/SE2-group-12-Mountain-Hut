import { vi } from 'vitest';

// A minimal mocked Express response, chainable like the real one.
// `extraMethods` adds further chainable methods (e.g. 'set', 'end') beyond
// the always-present 'status' and 'json'.
export function createMockResponse(extraMethods = []) {
  const res = {};
  for (const method of ['status', 'json', ...extraMethods]) {
    res[method] = vi.fn().mockReturnValue(res);
  }
  return res;
}
