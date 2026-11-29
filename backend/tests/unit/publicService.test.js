import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicMealDetails } from "../../src/services/publicService.js";

const findSlots = vi.hoisted(() => vi.fn());

vi.mock("../../src/db/index.js", () => ({
  models: {
    Slot: { findAll: findSlots },
    Menu: {},
  },
}));

const testSlot = {
  id: 1,
  date: "2026-11-29",
  startTime: "12:00",
  status: "OPEN",
  duration: 120,
  totalCapacity: 50,
  meal: "LUNCH",
};

const testMenu = {
  id: 1,
  price: 25,
  description: "Pasta, main course and dessert",
  slotId: 1,
};

const testDate = Date.now();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublicMealDetails", () => {
  it("returns an empty list if no slot is found", async () => {
    findSlots.mockResolvedValue([]);
    await expect(getPublicMealDetails(testDate)).resolves.toEqual([]);
  });

  it("exposes only public information", async () => {
    findSlots.mockResolvedValue([
      {
        ...testSlot,
        menus: [testMenu],
      },
    ]);
    const mealDetails = await getPublicMealDetails(testDate);
    expect(mealDetails).toEqual([
      {
        date: testSlot.date,
        startTime: testSlot.startTime,
        duration: testSlot.duration,
        meal: testSlot.meal,
        menus: [
          {
            description: testMenu.description,
            price: testMenu.price,
          },
        ],
      },
    ]);
  });

  it("returns empty meal details", async () => {
    findSlots.mockResolvedValue([
      {
        ...testSlot,
        menus: [],
      },
    ]);
    const mealDetails = await getPublicMealDetails(testDate);
    expect(mealDetails).toEqual([
      {
        date: testSlot.date,
        startTime: testSlot.startTime,
        duration: testSlot.duration,
        meal: testSlot.meal,
        menus: [],
      },
    ]);
  });
});
