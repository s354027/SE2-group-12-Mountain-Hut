import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowser } from "../helpers/apiBrowser.js";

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
});
