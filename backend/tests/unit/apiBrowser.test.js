import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowser, login } from "../helpers/apiBrowser.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createBrowser", () => {
  it("returns null data when the response body is empty", async () => {
    const response = {
      status: 204,
      headers: { getSetCookie: () => [] },
      text: vi.fn().mockResolvedValue(""),
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    const browser = createBrowser("http://localhost");

    await expect(browser("DELETE", "/api/resource")).resolves.toEqual({
      status: 204,
      data: null,
    });
  });

  it("sends cookies from previous responses on subsequent requests", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        headers: { getSetCookie: () => ["session=abc; Path=/"] },
        text: vi.fn().mockResolvedValue("{}"),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: { getSetCookie: () => [] },
        text: vi.fn().mockResolvedValue("{}"),
      });
    vi.stubGlobal("fetch", fetch);
    const browser = createBrowser("http://localhost");

    await browser("POST", "/login");
    await browser("GET", "/profile");

    expect(fetch.mock.calls[1][1].headers).toEqual({ Cookie: "session=abc" });
  });
});

describe("login", () => {
  it("returns a browser after a successful login", async () => {
    const fetch = vi.fn().mockResolvedValue({
      status: 200,
      headers: { getSetCookie: () => [] },
      text: vi.fn().mockResolvedValue("{}"),
    });
    vi.stubGlobal("fetch", fetch);

    const browser = await login("http://localhost", "user@example.com", "password");

    expect(browser).toBeTypeOf("function");
    expect(fetch).toHaveBeenCalledWith(
      "http://localhost/api/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "user@example.com", password: "password" }),
      }),
    );
  });

  it("rejects when the login response is not successful", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 401,
        headers: { getSetCookie: () => [] },
        text: vi.fn().mockResolvedValue("{}"),
      }),
    );

    await expect(login("http://localhost", "user@example.com", "wrong")).rejects.toThrow();
  });
});
