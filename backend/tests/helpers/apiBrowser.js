import { expect } from 'vitest';

// Keep the session cookie between requests, just like a browser.
export function createBrowser(baseUrl) {
  let cookie = '';

  return async function request(method, path, body) {
    const hasBody = body !== undefined;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {})
      },
      body: hasBody ? JSON.stringify(body) : undefined
    });

    const setCookies = response.headers.getSetCookie();
    if (setCookies.length) {
      cookie = setCookies.map((value) => value.split(';')[0]).join('; ');
    }

    const responseText = await response.text();
    let data = null;
    try {
      data = responseText ? JSON.parse(responseText) : null;
    } catch {
      // Keep non-JSON responses as null.
    }

    return { status: response.status, data };
  };
}

export async function login(baseUrl, email, password) {
  const browser = createBrowser(baseUrl);
  const response = await browser('POST', '/api/auth/login', { email, password });
  expect(response.status).toBe(200);
  return browser;
}

/**
 * Checks that a staff-only endpoint rejects an unauthenticated request
 * with 401, and a request from a signed-in but unauthorized user (e.g. a
 * hiker) with 403.
 */
export async function expectRoleRestricted({ baseUrl, deniedBrowser, method, path, body }) {
  const anonymousBrowser = createBrowser(baseUrl);
  const unauthenticated = await anonymousBrowser(method, path, body);
  expect(unauthenticated.status).toBe(401);

  const forbidden = await deniedBrowser(method, path, body);
  expect(forbidden.status).toBe(403);
}
