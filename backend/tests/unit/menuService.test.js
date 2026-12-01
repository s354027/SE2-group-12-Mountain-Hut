import { beforeEach, describe, expect, it, vi } from "vitest";

const { findByPkMenu, createMenu: createMenuModel, findAllMenu } = vi.hoisted(() => ({
  findByPkMenu: vi.fn(),
  createMenu: vi.fn(),
  findAllMenu: vi.fn(),
}));

const { findByPkSlot } = vi.hoisted(() => ({
  findByPkSlot: vi.fn(),
}));

const { transaction } = vi.hoisted(() => ({
  transaction: vi.fn((_options, callback) => callback({})),
}));

vi.mock("../../src/db/index.js", () => ({
  sequelize: { transaction },
  models: {
    Menu: { findByPk: findByPkMenu, create: createMenuModel, findAll: findAllMenu },
    Slot: { findByPk: findByPkSlot },
  },
}));

import {
  createMenu,
  getMenuById,
  getMenusBySlot,
  getPreviousMenus,
  updateMenu,
  deleteMenu,
  MenuError,
} from "../../src/services/menuService.js";

const FUTURE_SLOT = { id: 10, date: "2099-01-01", startTime: "20:00:00" };
const PAST_SLOT = { id: 11, date: "2000-01-01", startTime: "08:00:00" };

async function expectMenuError(promise, status, message) {
  await expect(promise).rejects.toBeInstanceOf(MenuError);
  await expect(promise).rejects.toMatchObject({ status, message });
}

beforeEach(() => {
  vi.clearAllMocks();
  transaction.mockImplementation((_options, callback) => callback({}));
});

describe("createMenu", () => {
  const validInput = { slotId: 10, managerId: 1, description: "Pasta, main course and dessert", price: 15 };

  it.each([0, -1, 1.5, NaN, "10"])("rejects an invalid slot ID (%s)", async (slotId) => {
    await expectMenuError(createMenu({ ...validInput, slotId }), 400, "Invalid slot ID");
    expect(findByPkSlot).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, NaN])("rejects an invalid manager ID (%s)", async (managerId) => {
    await expectMenuError(createMenu({ ...validInput, managerId }), 400, "Invalid manager ID");
    expect(findByPkSlot).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "", "   ", 42])("rejects a missing or blank description (%s)", async (description) => {
    await expectMenuError(createMenu({ ...validInput, description }), 400, "Menu description is required");
  });

  it.each(["free", NaN, Infinity, -1])("rejects an invalid price (%s)", async (price) => {
    await expectMenuError(createMenu({ ...validInput, price }), 400, "Invalid menu price");
  });

  it("allows a null price", async () => {
    findByPkSlot.mockResolvedValue(FUTURE_SLOT);
    createMenuModel.mockResolvedValue({ id: 1, ...validInput, price: null });

    await expect(createMenu({ ...validInput, price: null })).resolves.toMatchObject({ price: null });
  });

  it("rejects a slot that does not exist", async () => {
    findByPkSlot.mockResolvedValue(null);

    await expectMenuError(createMenu(validInput), 404, "Slot not found");
    expect(createMenuModel).not.toHaveBeenCalled();
  });

  it("rejects a slot that has already started", async () => {
    findByPkSlot.mockResolvedValue(PAST_SLOT);

    await expectMenuError(createMenu(validInput), 409, "Slot has already started");
    expect(createMenuModel).not.toHaveBeenCalled();
  });

  it("creates the menu for a valid, future slot", async () => {
    findByPkSlot.mockResolvedValue(FUTURE_SLOT);
    const created = { id: 1, ...validInput };
    createMenuModel.mockResolvedValue(created);

    await expect(createMenu(validInput)).resolves.toBe(created);
    expect(createMenuModel).toHaveBeenCalledWith(
      {
        slotId: validInput.slotId,
        managerId: validInput.managerId,
        description: validInput.description,
        price: validInput.price,
      },
      { transaction: {} }
    );
  });
});

describe("getMenuById", () => {
  it.each([0, -1, 1.5, NaN])("rejects an invalid menu ID (%s)", async (menuId) => {
    await expectMenuError(getMenuById(menuId), 400, "Invalid menu ID");
    expect(findByPkMenu).not.toHaveBeenCalled();
  });

  it("rejects a menu that does not exist", async () => {
    findByPkMenu.mockResolvedValue(null);

    await expectMenuError(getMenuById(1), 404, "Menu not found");
  });

  it("returns the menu when found", async () => {
    const menu = { id: 1, description: "Pasta" };
    findByPkMenu.mockResolvedValue(menu);

    await expect(getMenuById(1)).resolves.toBe(menu);
  });
});

describe("getMenusBySlot", () => {
  it.each([0, -1, 1.5, NaN])("rejects an invalid slot ID (%s)", async (slotId) => {
    await expectMenuError(getMenusBySlot(slotId), 400, "Invalid slot ID");
    expect(findByPkSlot).not.toHaveBeenCalled();
  });

  it("rejects a slot that does not exist", async () => {
    findByPkSlot.mockResolvedValue(null);

    await expectMenuError(getMenusBySlot(10), 404, "Slot not found");
    expect(findAllMenu).not.toHaveBeenCalled();
  });

  it("returns every menu for the slot", async () => {
    findByPkSlot.mockResolvedValue(FUTURE_SLOT);
    const menus = [{ id: 1 }, { id: 2 }];
    findAllMenu.mockResolvedValue(menus);

    await expect(getMenusBySlot(10)).resolves.toBe(menus);
    expect(findAllMenu).toHaveBeenCalledWith({ where: { slotId: 10 } });
  });
});

describe("getPreviousMenus", () => {
  it("returns menus ordered by their slot's date and start time, most recent first", async () => {
    const menus = [{ id: 2 }, { id: 1 }];
    findAllMenu.mockResolvedValue(menus);

    await expect(getPreviousMenus()).resolves.toBe(menus);
    expect(findAllMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        order: [
          [{ model: expect.anything(), as: "slot" }, "date", "DESC"],
          [{ model: expect.anything(), as: "slot" }, "startTime", "DESC"],
          ["id", "DESC"],
        ],
      })
    );
  });
});

describe("updateMenu", () => {
  const validUpdate = { description: "Updated pasta dish" };

  it("rejects a missing or blank description before touching the database", async () => {
    await expectMenuError(updateMenu(1, { description: "  " }), 400, "Menu description is required");
    expect(findByPkMenu).not.toHaveBeenCalled();
  });

  it("rejects an invalid price before touching the database", async () => {
    await expectMenuError(updateMenu(1, { ...validUpdate, price: -5 }), 400, "Invalid menu price");
    expect(findByPkMenu).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, NaN])("rejects an invalid menu ID (%s)", async (menuId) => {
    await expectMenuError(updateMenu(menuId, validUpdate), 400, "Invalid menu ID");
  });

  it("rejects a menu that does not exist", async () => {
    findByPkMenu.mockResolvedValue(null);

    await expectMenuError(updateMenu(1, validUpdate), 404, "Menu not found");
  });

  it("rejects a menu whose slot is missing", async () => {
    findByPkMenu.mockResolvedValue({ slot: null, update: vi.fn() });

    await expectMenuError(updateMenu(1, validUpdate), 404, "Slot not found");
  });

  it("rejects editing a menu once its slot has already started", async () => {
    findByPkMenu.mockResolvedValue({ slot: PAST_SLOT, update: vi.fn() });

    await expectMenuError(updateMenu(1, validUpdate), 409, "Slot has already started");
  });

  it("updates only the description when no price is given", async () => {
    const update = vi.fn().mockResolvedValue({ id: 1, ...validUpdate });
    findByPkMenu.mockResolvedValue({ slot: FUTURE_SLOT, update });

    await updateMenu(1, validUpdate);

    expect(update).toHaveBeenCalledWith({ description: validUpdate.description }, { transaction: {} });
  });

  it("updates the price when one is given", async () => {
    const update = vi.fn().mockResolvedValue({ id: 1 });
    findByPkMenu.mockResolvedValue({ slot: FUTURE_SLOT, update });

    await updateMenu(1, { ...validUpdate, price: 30 });

    expect(update).toHaveBeenCalledWith({ description: validUpdate.description, price: 30 }, { transaction: {} });
  });

  it("clears the price when it is explicitly set to null", async () => {
    const update = vi.fn().mockResolvedValue({ id: 1 });
    findByPkMenu.mockResolvedValue({ slot: FUTURE_SLOT, update });

    await updateMenu(1, { ...validUpdate, price: null });

    expect(update).toHaveBeenCalledWith({ description: validUpdate.description, price: null }, { transaction: {} });
  });
});

describe("deleteMenu", () => {
  it.each([0, -1, 1.5, NaN])("rejects an invalid menu ID (%s)", async (menuId) => {
    await expectMenuError(deleteMenu(menuId), 400, "Invalid menu ID");
  });

  it("rejects a menu that does not exist", async () => {
    findByPkMenu.mockResolvedValue(null);

    await expectMenuError(deleteMenu(1), 404, "Menu not found");
  });

  it("rejects deleting a menu once its slot has already started", async () => {
    findByPkMenu.mockResolvedValue({ slot: PAST_SLOT, destroy: vi.fn() });

    await expectMenuError(deleteMenu(1), 409, "Slot has already started");
  });

  it("deletes the menu for a future slot", async () => {
    const destroy = vi.fn().mockResolvedValue();
    findByPkMenu.mockResolvedValue({ slot: FUTURE_SLOT, destroy });

    await deleteMenu(1);

    expect(destroy).toHaveBeenCalledWith({ transaction: {} });
  });
});
