import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getPublicMealDetailsService } = vi.hoisted(() => ({
  getPublicMealDetailsService: vi.fn(),
}));

vi.mock("../../src/services/publicService.js", () => ({
  getPublicMealDetails: getPublicMealDetailsService,
}));

import { getPublicMealDetails } from "../../src/controllers/publicController.js";

function createResponse() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe("getPublicMealDetails controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects invalid dates", async () => {
    const res = createResponse();

    await getPublicMealDetails({ query: { date: "invalid date" } }, res);

    expect(getPublicMealDetailsService).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "A valid date in YYYY-MM-DD format is required",
    });
  });

  it("returns meal details for a valid date", async () => {
    const mealDetails = [{ date: "2026-11-29", meal: "LUNCH", menus: [] }];
    getPublicMealDetailsService.mockResolvedValue(mealDetails);
    const res = createResponse();

    await getPublicMealDetails({ query: { date: "2026-11-29" } }, res);

    expect(getPublicMealDetailsService).toHaveBeenCalledWith("2026-11-29");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mealDetails);
  });

  it("returns 500 when retrieving meal details fails", async () => {
    const error = new Error("database unavailable");
    vi.spyOn(console, "error").mockImplementation(() => {});
    getPublicMealDetailsService.mockRejectedValue(error);
    const res = createResponse();

    await getPublicMealDetails({ query: { date: "2026-11-29" } }, res);

    expect(console.error).toHaveBeenCalledWith(
      "Error retrieving public meal details:",
      error,
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: "Failed to retrieve meal details",
    });
  });
});
