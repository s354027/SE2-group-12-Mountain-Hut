import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser, login } from "../helpers/apiBrowser.js";

const tempDir = mkdtempSync(join(tmpdir(), "mh-hike-api-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

const { default: app } = await import("../../src/app.js");
const { sequelize, models } = await import("../../src/db/index.js");
const { hashPassword } = await import("../../src/services/authService.js");

const PASSWORD = "hike-integration-password";
const USERS = {
  hiker: {
    firstName: "Hiker",
    lastName: "One",
    email: "hike-one@test.it",
    role: "HIKER",
  },
  otherHiker: {
    firstName: "Hiker",
    lastName: "Two",
    email: "hike-two@test.it",
    role: "HIKER",
  },
  employee: {
    firstName: "Employee",
    lastName: "One",
    email: "hike-employee@test.it",
    role: "EMPLOYEE",
  },
  warden: {
    firstName: "Warden",
    lastName: "One",
    email: "hike-warden@test.it",
    role: "WARDEN",
  },
  pendingHiker: {
    firstName: "Pending",
    lastName: "Hiker",
    email: "hike-pending@test.it",
    role: "HIKER",
    mustChangePassword: true,
  },
};

let server;
let baseUrl;
let users;

async function loginAs(user) {
  return login(baseUrl, user.email, PASSWORD);
}

function hikeTimes(departureHours = 2, returnHours = 6) {
  const now = Date.now();
  return {
    departureTime: new Date(now + departureHours * 60 * 60 * 1000),
    expectedReturnTime: new Date(now + returnHours * 60 * 60 * 1000),
  };
}

async function createHike(hikerId, options = {}) {
  return models.Hike.create({
    hikerId,
    destination: options.destination ?? "Rifugio Gastaldi",
    ...hikeTimes(options.departureHours ?? 2, options.returnHours ?? 6),
    status: options.status ?? "ONGOING",
  });
}

beforeAll(async () => {
  await sequelize.sync({ force: true });
  const passwordHash = await hashPassword(PASSWORD);
  users = {};

  for (const [key, user] of Object.entries(USERS)) {
    users[key] = await models.User.create({ ...user, passwordHash });
  }

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await models.Hike.destroy({ where: {} });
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

describe("PATCH /api/hikes/:id/close", () => {
  it("requires an authenticated hiker", async () => {
    const hike = await createHike(users.hiker.id);

    expect(
      (await createBrowser(baseUrl)("PATCH", `/api/hikes/${hike.id}/close`))
        .status,
    ).toBe(401);

    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("rejects employee role", async () => {
    const hike = await createHike(users.hiker.id);

    expect(
      (
        await (
          await loginAs(users.employee)
        )("PATCH", `/api/hikes/${hike.id}/close`)
      ).status,
    ).toBe(403);

    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("rejects warden role", async () => {
    const hike = await createHike(users.hiker.id);

    expect(
      (
        await (
          await loginAs(users.warden)
        )("PATCH", `/api/hikes/${hike.id}/close`)
      ).status,
    ).toBe(403);

    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("requires the hiker to have changed their password", async () => {
    const hike = await createHike(users.hiker.id);

    const response = await (
      await loginAs(users.pendingHiker)
    )("PATCH", `/api/hikes/${hike.id}/close`);

    expect(response.status).toBe(403);
    expect(response.data.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("marks the hiker's own hike as returned and persists the change", async () => {
    const hike = await createHike(users.hiker.id);

    const response = await (
      await loginAs(users.hiker)
    )("PATCH", `/api/hikes/${hike.id}/close`);

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      id: hike.id,
      hikerId: users.hiker.id,
      status: "RETURNED",
    });

    // The change should be persisted in the database.
    expect((await models.Hike.findByPk(hike.id)).status).toBe("RETURNED");
  });

  it("rejects negative and invalid IDs", async () => {
    const browser = await loginAs(users.hiker);

    expect(
      (await browser("PATCH", "/api/hikes/not-a-number/close")).status,
    ).toBe(400);

    expect((await browser("PATCH", "/api/hikes/0/close")).status).toBe(400);
    expect((await browser("PATCH", "/api/hikes/-1/close")).status).toBe(400);
  });

  it("rejects attempts to close other hikers' hikes", async () => {
    const otherHike = await createHike(users.otherHiker.id);

    const response = await (
      await loginAs(users.hiker)
    )("PATCH", `/api/hikes/${otherHike.id}/close`);

    expect(response.status).toBe(404); // The hike is not found for this hiker.
    expect((await models.Hike.findByPk(otherHike.id)).status).toBe("ONGOING");
  });

  it("rejects attempts to close hikes that are already closed", async () => {
    // Create a hike that is already marked as returned.
    const returnedHike = await createHike(users.hiker.id, {
      status: "RETURNED",
    });

    const response = await (
      await loginAs(users.hiker)
    )("PATCH", `/api/hikes/${returnedHike.id}/close`);

    expect(response.status).toBe(409);
    expect((await models.Hike.findByPk(returnedHike.id)).status).toBe(
      "RETURNED",
    );
  });

  it("rejects attempts to close hikes that do not exist", async () => {
    const nonExistentId = 9999; // Assuming this ID does not exist in the database.

    const response = await (
      await loginAs(users.hiker)
    )("PATCH", `/api/hikes/${nonExistentId}/close`);

    expect(response.status).toBe(404);
    expect(await models.Hike.findByPk(nonExistentId)).toBe(null);
  });

  it("catches concurrent close requests and allows only one to succeed", async () => {
    const hike = await createHike(users.hiker.id);

    // Simulate two concurrent requests to close the same hike.
    const [response1, response2] = await Promise.all([
      loginAs(users.hiker).then((browser) =>
        browser("PATCH", `/api/hikes/${hike.id}/close`),
      ),
      loginAs(users.hiker).then((browser) =>
        browser("PATCH", `/api/hikes/${hike.id}/close`),
      ),
    ]);

    // One request should succeed, and the other should fail with a 409 conflict.
    const successResponse = [response1, response2].find(
      (res) => res.status === 200,
    );
    const conflictResponse = [response1, response2].find(
      (res) => res.status === 409,
    );

    expect(successResponse).toBeDefined();
    expect(conflictResponse).toBeDefined();

    // The hike should be marked as returned in the database.
    expect((await models.Hike.findByPk(hike.id)).status).toBe("RETURNED");
  });
});
