import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser, login } from "../helpers/apiBrowser.js";

const tempDir = mkdtempSync(join(tmpdir(), "mh-menu-api-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

const { default: app } = await import("../../src/app.js");
const { sequelize, models } = await import("../../src/db/index.js");
const { hashPassword } = await import("../../src/services/authService.js");

const PASSWORD = "menu-api-test-password";

let server;
let baseUrl;
let employee;
let employeeBrowser;

beforeAll(async () => {
  await sequelize.sync({ force: true });

  const passwordHash = await hashPassword(PASSWORD);
  employee = await models.User.create({
    firstName: "Menu",
    lastName: "Tester",
    email: "menu-api-employee@test.it",
    role: "EMPLOYEE",
    passwordHash,
  });

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  employeeBrowser = await login(baseUrl, employee.email, PASSWORD);
});

beforeEach(async () => {
  await models.Menu.destroy({ where: {} });
  await models.Slot.destroy({ where: {} });
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await sequelize.close();
  rmSync(tempDir, { recursive: true, force: true });
});

function createSlot(overrides = {}) {
  const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return models.Slot.create({
    date: futureDate,
    startTime: "12:00",
    duration: 90,
    meal: "LUNCH",
    totalCapacity: 10,
    status: "OPEN",
    ...overrides,
  });
}

describe("Menu API", () => {
  it("requires authentication", async () => {
    const anonymousBrowser = createBrowser(baseUrl);

    const response = await anonymousBrowser("GET", "/api/menus?slotId=1");

    expect(response.status).toBe(401);
  });

  it("returns an empty menu list for an existing slot", async () => {
    const slot = await createSlot();

    const response = await employeeBrowser(
      "GET",
      `/api/menus?slotId=${slot.id}`,
    );

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it("creates a menu for a future slot", async () => {
    const slot = await createSlot();

    const response = await employeeBrowser("POST", "/api/menus", {
      slotId: slot.id,
      description: "Test Menu",
      price: 15.5,
    });

    expect(response.status).toBe(201);
    expect(response.data).toHaveProperty("id");
  });

  it("rejects menu creation for a past slot", async () => {
    const pastDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const pastSlot = await createSlot({ date: pastDate });

    const response = await employeeBrowser("POST", "/api/menus", {
      slotId: pastSlot.id,
      description: "Past Menu",
      price: 10.0,
    });

    expect(response.status).toBe(409);
    expect(response.data.error).toBe("Slot has already started");
  });

  it.each([
    {
      slotId: null,
      description: "Menu",
      price: 10.0,
      error: "Invalid slot ID",
    },
    {
      slotId: 1,
      description: "",
      price: 10.0,
      error: "Menu description is required",
    },
    {
      slotId: 1,
      description: "Menu",
      price: -5.0,
      error: "Invalid menu price",
    },
    {
      slotId: 1,
      description: "Menu",
      price: "free",
      error: "Invalid menu price",
    },
  ])(
    "rejects menu creation with invalid data",
    async ({ slotId, description, price, error }) => {
      await createSlot();
      const response = await employeeBrowser("POST", "/api/menus", {
        slotId,
        description,
        price,
      });

      expect(response.status).toBe(400);
      expect(response.data.error).toBe(error);
    },
  );

  it("returns a JSON error for an array request body", async () => {
    const response = await employeeBrowser("POST", "/api/menus", []);

    expect(response.status).toBe(400);
    expect(response.data.error).toBe("Invalid request body");
  });

  it.each([null, undefined, "invalid"])(
    "rejects a request body before controller validation",
    async (body) => {
      const response = await employeeBrowser("POST", "/api/menus", body);
      expect(response.status).toBe(400);
    },
  );

  it("rejects create menu for non existing slot", async () => {
    const response = await employeeBrowser("POST", "/api/menus", {
      slotId: 999,
      description: "Test Menu",
      price: 25,
    });

    expect(response.status).toBe(404);
    expect(response.data.error).toBe("Slot not found");
  });

  it.todo("deletes existing menu", async () => {
    const slot = createSlot();

    const menu = await employeeBrowser("POST", "/api/menus", {
      slotId: slot.id,
      description: "Test Menu",
    });

    const response = await employeeBrowser(
      "DELETE",
      `/api/menus/${menu.data.id}`,
    );

    expect(response.status).toBe(204);
  });

  it("rejects deletion of non-existing menu", async () => {
    const response = await employeeBrowser("DELETE", "/api/menus/999");
    expect(response.status).toBe(404);
    expect(response.data.error).toBe("Menu not found");
  });

  it.todo("covers menu retrieval by ID", async () => {
    const slot = await createSlot();

    const menu = await employeeBrowser("POST", "/api/menus", {
      slotId: slot.id,
      description: "Test Menu",
    });

    const response = await employeeBrowser("GET", `/api/menus/${menu.id}`);

    expect(response.status).toBe(200);
    expect(response.data).toHaveProperty("id", menu.id);
    expect(response.data).toHaveProperty("description", "Test Menu");
    expect(response.data).toHaveProperty("slot");
    expect(response.data.slot).toHaveProperty("id", slot.id);
  });

  it("rejects retrieval of non-existing menu", async () => {
    const response = await employeeBrowser("GET", "/api/menus/999");
    expect(response.status).toBe(404);
    expect(response.data.error).toBe("Menu not found");
  });

  it("covers menu retrieval by slot", async () => {
    const slot = await createSlot();

    const createdMenu = await employeeBrowser("POST", "/api/menus", {
      slotId: slot.id,
      description: "Test Menu",
    });
    expect(createdMenu.status).toBe(201);

    const response = await employeeBrowser(
      "GET",
      `/api/menus?slotId=${slot.id}`,
    );

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
    expect(response.data[0]).toHaveProperty("id", createdMenu.data.id);
  });

  it("reject menu retrieval by slot ID in case of non-existing slot", async () => {
    const response = await employeeBrowser("GET", "/api/menus?slotId=999");
    expect(response.status).toBe(404);
    expect(response.data.error).toBe("Slot not found");
  });

  it.each([null, "abc"])("rejects invalid slot ID", async (slotId) => {
    const response = await employeeBrowser(
      "GET",
      `/api/menus?slotId=${slotId}`,
    );
    expect(response.status).toBe(400);
    expect(response.data.error).toBe("Invalid slot ID");
  });

  it.todo("covers menu history", async () => {
    const slot = await createSlot();

    const testMenu1 = models.Menu.create({
      price: 25,
      description: "Test Menu 1",
      managerId: 1,
      slotId: slot.id,
    });

    const testMenu2 = models.Menu.create({
      price: 25,
      description: "Test Menu 2",
      managerId: 1,
      slotId: slot.id,
    });

    const response = await employeeBrowser("GET", "/api/menus/history");

    expect(response.status).toBe(200);
    expect(response.data[0]).toMatchObject(testMenu1);
    expect(response.data[1]).toMatchObject(testMenu2);
  });

  it("returns empty list in case of empty menu history", async () => {
    const response = await employeeBrowser("GET", "/api/menus/history");

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject([]);
  });

  it("covers menu updates", async () => {
    const slot = await createSlot();

    const testMenu = await models.Menu.create({
      price: 25,
      description: "Test Menu",
      managerId: employee.id,
      slotId: slot.id,
    });

    const newPrice = 20;
    const newDescription = "New Test Menu";

    const response = await employeeBrowser("PUT", `/api/menus/${testMenu.id}`, {
      description: newDescription,
      price: newPrice,
    });

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      id: testMenu.id,
      price: newPrice,
      description: newDescription,
    });
  });

  it("rejects update in case of non-existing menu", async () => {
    const response = await employeeBrowser("PUT", `/api/menus/999`, {
      description: "Test",
    });

    expect(response.status).toBe(404);
    expect(response.data.error).toBe("Menu not found");
  });

  it("price update is optional", async () => {
    const slot = await createSlot();

    const testMenu = await models.Menu.create({
      price: 25,
      description: "Test Menu",
      managerId: employee.id,
      slotId: slot.id,
    });

    const newDescription = "New Test Menu";

    const response = await employeeBrowser("PUT", `/api/menus/${testMenu.id}`, {
      description: newDescription,
    });

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      id: testMenu.id,
      price: testMenu.price,
      description: newDescription,
    });
  });

  it.each([
    {
      price: "-1",
      description: "Test",
      error: "Invalid menu price",
    },
    {
      price: "30",
      description: "",
      error: "Menu description is required",
    },
    {
      price: "30",
      description: undefined,
      error: "Menu description is required",
    },
    { price: "30", description: 100, error: "Menu description is required" },
  ])(
    "rejects invalid price and description",
    async ({ price, description, error }) => {
      const slot = await createSlot();

      const testMenu = await models.Menu.create({
        price: 25,
        description: "Test Menu",
        managerId: employee.id,
        slotId: slot.id,
      });

      const response = await employeeBrowser(
        "PUT",
        `/api/menus/${testMenu.id}`,
        {
          description: description,
          price: price,
        },
      );

      expect(response.status).toBe(400);
      expect(response.data.error).toMatch(error);
    },
  );
});
