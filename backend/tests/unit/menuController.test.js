import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createMenuService,
  getMenuByIdService,
  getMenusBySlotService,
  getPreviousMenusService,
  updateMenuService,
  deleteMenuService,
} = vi.hoisted(() => ({
  createMenuService: vi.fn(),
  getMenuByIdService: vi.fn(),
  getMenusBySlotService: vi.fn(),
  getPreviousMenusService: vi.fn(),
  updateMenuService: vi.fn(),
  deleteMenuService: vi.fn(),
}));

vi.mock("../../src/services/menuService.js", () => {
  class MenuError extends Error {
    constructor(status, message) {
      super(message);
      this.name = "MenuError";
      this.status = status;
    }
  }
  return {
    createMenu: createMenuService,
    getMenuById: getMenuByIdService,
    getMenusBySlot: getMenusBySlotService,
    getPreviousMenus: getPreviousMenusService,
    updateMenu: updateMenuService,
    deleteMenu: deleteMenuService,
    MenuError,
  };
});

import {
  createMenu,
  getMenuById,
  getMenusBySlot,
  getPreviousMenus,
  updateMenu,
  deleteMenu,
} from "../../src/controllers/menuController.js";
import { MenuError } from "../../src/services/menuService.js";

function mockRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createMenu", () => {
  function mockReq(body) {
    return { body, session: { user: { id: 7 } } };
  }

  it.each([null, [1, 2], "string"])("rejects a malformed body (%s)", async (body) => {
    const res = mockRes();

    await createMenu(mockReq(body), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid request body" });
    expect(createMenuService).not.toHaveBeenCalled();
  });

  it("forwards the authenticated manager ID, defaulting price to null", async () => {
    const res = mockRes();
    createMenuService.mockResolvedValue({ id: 1 });

    await createMenu(mockReq({ slotId: 10, description: "Pasta" }), res);

    expect(createMenuService).toHaveBeenCalledWith({
      slotId: 10,
      managerId: 7,
      description: "Pasta",
      price: null,
    });
  });

  it("returns 201 with the created menu", async () => {
    const res = mockRes();
    const menu = { id: 1, description: "Pasta" };
    createMenuService.mockResolvedValue(menu);

    await createMenu(mockReq({ slotId: 10, description: "Pasta", price: 12 }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(menu);
  });

  it("maps a MenuError to its own status and message", async () => {
    const res = mockRes();
    createMenuService.mockRejectedValue(new MenuError(409, "Slot has already started"));

    await createMenu(mockReq({ slotId: 10, description: "Pasta" }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot has already started" });
  });

  it("maps a SequelizeValidationError to 400", async () => {
    const res = mockRes();
    const error = new Error("validation failed");
    error.name = "SequelizeValidationError";
    createMenuService.mockRejectedValue(error);

    await createMenu(mockReq({ slotId: 10, description: "Pasta" }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid menu data" });
  });

  it("maps an unexpected error to 500", async () => {
    const res = mockRes();
    createMenuService.mockRejectedValue(new Error("database unavailable"));

    await createMenu(mockReq({ slotId: 10, description: "Pasta" }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Menu operation failed" });
    expect(console.error).toHaveBeenCalled();
  });
});

describe("getMenuById", () => {
  it("returns 200 with the menu for a valid ID", async () => {
    const res = mockRes();
    const menu = { id: 1, description: "Pasta" };
    getMenuByIdService.mockResolvedValue(menu);

    await getMenuById({ params: { id: "1" } }, res);

    expect(getMenuByIdService).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(menu);
  });

  it("maps a MenuError to its own status and message", async () => {
    const res = mockRes();
    getMenuByIdService.mockRejectedValue(new MenuError(404, "Menu not found"));

    await getMenuById({ params: { id: "999" } }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Menu not found" });
  });
});

describe("getMenusBySlot", () => {
  it.each([undefined, "abc", "1.5", "-1", ""])("rejects an invalid slot ID (%s)", async (slotId) => {
    const res = mockRes();

    await getMenusBySlot({ query: { slotId } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid slot ID" });
    expect(getMenusBySlotService).not.toHaveBeenCalled();
  });

  it("returns 200 with the menus for a valid slot ID", async () => {
    const res = mockRes();
    const menus = [{ id: 1 }, { id: 2 }];
    getMenusBySlotService.mockResolvedValue(menus);

    await getMenusBySlot({ query: { slotId: "10" } }, res);

    expect(getMenusBySlotService).toHaveBeenCalledWith(10);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(menus);
  });

  it("maps a MenuError to its own status and message", async () => {
    const res = mockRes();
    getMenusBySlotService.mockRejectedValue(new MenuError(404, "Slot not found"));

    await getMenusBySlot({ query: { slotId: "999" } }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot not found" });
  });
});

describe("getPreviousMenus", () => {
  it("returns 200 with the previous menus", async () => {
    const res = mockRes();
    const menus = [{ id: 1 }];
    getPreviousMenusService.mockResolvedValue(menus);

    await getPreviousMenus({}, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(menus);
  });

  it("maps an unexpected error to 500", async () => {
    const res = mockRes();
    getPreviousMenusService.mockRejectedValue(new Error("boom"));

    await getPreviousMenus({}, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Menu operation failed" });
  });
});

describe("updateMenu", () => {
  it.each([null, [1, 2]])("rejects a malformed body (%s)", async (body) => {
    const res = mockRes();

    await updateMenu({ params: { id: "1" }, body }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid request body" });
    expect(updateMenuService).not.toHaveBeenCalled();
  });

  it("forwards the menu ID and update fields", async () => {
    const res = mockRes();
    const updated = { id: 1, description: "New dish", price: 20 };
    updateMenuService.mockResolvedValue(updated);

    await updateMenu({ params: { id: "1" }, body: { description: "New dish", price: 20 } }, res);

    expect(updateMenuService).toHaveBeenCalledWith(1, { description: "New dish", price: 20 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updated);
  });

  it("maps a MenuError to its own status and message", async () => {
    const res = mockRes();
    updateMenuService.mockRejectedValue(new MenuError(409, "Slot has already started"));

    await updateMenu({ params: { id: "1" }, body: { description: "New dish" } }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot has already started" });
  });
});

describe("deleteMenu", () => {
  it("returns 204 with no body on success", async () => {
    const res = mockRes();
    deleteMenuService.mockResolvedValue();

    await deleteMenu({ params: { id: "1" } }, res);

    expect(deleteMenuService).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.send).toHaveBeenCalledWith();
  });

  it("maps a MenuError to its own status and message", async () => {
    const res = mockRes();
    deleteMenuService.mockRejectedValue(new MenuError(404, "Menu not found"));

    await deleteMenu({ params: { id: "999" } }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Menu not found" });
  });
});
