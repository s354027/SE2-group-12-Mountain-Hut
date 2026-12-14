// Builds a fetch Response-shaped object for tests that stub global fetch.
export function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}
