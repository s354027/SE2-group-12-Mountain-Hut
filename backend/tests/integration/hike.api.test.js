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

describe("POST /api/hikes", () => {

    function validHikeBody(overrides = {}) {
        return {
            destination: "Rifugio Quintino Sella",
            route: "Via the Chiaretto lake",
            waypoints: ["Lago Grande di Viso", "Viso Mozzo"],
            ...hikeTimes(2, 6),
            ...overrides
        };
    }

    // Verifies successful hike registration and database persistence.
    it("registers a hike and persists all its information", async () => {
        const browser = await loginAs(users.hiker);
        const body = validHikeBody();

        const response = await browser("POST", "/api/hikes", body);

        expect(response.status).toBe(201);

        expect(response.data).toMatchObject({
            hikerId: users.hiker.id,
            destination: body.destination,
            route: body.route,
            waypoints: body.waypoints,
            departureTime: body.departureTime.toISOString(),
            expectedReturnTime: body.expectedReturnTime.toISOString(),
            status: "ONGOING"
        });

        // Retrieve the registered hike from the real database.
        const persistedHike = await models.Hike.findByPk(
            response.data.id
        );

        expect(persistedHike).not.toBeNull();

        expect(persistedHike.toJSON()).toMatchObject({
            hikerId: users.hiker.id,
            destination: body.destination,
            route: body.route,
            waypoints: body.waypoints,
            departureTime: body.departureTime,
            expectedReturnTime: body.expectedReturnTime,
            status: "ONGOING"
        });

        expect(await models.Hike.count()).toBe(1);
    });

    // Verifies that a hike can be registered without optional information.
    it("registers a hike without route and waypoints", async () => {
        const browser = await loginAs(users.hiker);

        const body = {
            destination: "Monte Viso",
            ...hikeTimes(2, 6)
        };

        const response = await browser("POST", "/api/hikes", body);

        expect(response.status).toBe(201);

        expect(response.data).toMatchObject({
            hikerId: users.hiker.id,
            destination: body.destination,
            route: null,
            waypoints: [],
            status: "ONGOING"
        });

        const persistedHike = await models.Hike.findByPk(
            response.data.id
        );

        expect(persistedHike).not.toBeNull();
        expect(persistedHike.route).toBeNull();
        expect(persistedHike.waypoints).toEqual([]);

        expect(await models.Hike.count()).toBe(1);
    });

    // Ensures that ownership and initial status cannot be manipulated.
    it("ignores client-provided hikerId and status", async () => {
        const browser = await loginAs(users.hiker);

        const body = validHikeBody({
            hikerId: users.otherHiker.id,
            status: "RETURNED"
        });

        const response = await browser("POST", "/api/hikes", body);

        expect(response.status).toBe(201);

        expect(response.data.hikerId).toBe(users.hiker.id);
        expect(response.data.status).toBe("ONGOING");

        const persistedHike = await models.Hike.findByPk(
            response.data.id
        );

        expect(persistedHike).not.toBeNull();
        expect(persistedHike.hikerId).toBe(users.hiker.id);
        expect(persistedHike.status).toBe("ONGOING");

        expect(await models.Hike.count({
            where: { hikerId: users.otherHiker.id }
        })).toBe(0);

        expect(await models.Hike.count()).toBe(1);
    });

    // Rejects hike registrations with missing mandatory information.
    it.each([
        ["destination", "destination is required"],
        ["departureTime", "departureTime must be a valid date"],
        ["expectedReturnTime", "expectedReturnTime must be a valid date"]
    ])(
        "rejects hike registration without %s",
        async (field, expectedError) => {
            const browser = await loginAs(users.hiker);

            const body = validHikeBody();
            delete body[field];

            const response = await browser("POST", "/api/hikes", body);

            expect(response.status).toBe(400);

            expect(response.data).toEqual({
                error: expectedError
            });

            expect(await models.Hike.count()).toBe(0);
        }
    );

    // Rejects invalid hike information without persisting any data.
    it.each([
        ["destination", "", "destination is required"],
        ["destination", "   ", "destination is required"],
        ["destination", 123, "destination is required"],
        ["route", 123, "Invalid route"],
        ["waypoints", "Monte Viso", "waypoints must be an array of non-empty strings"],
        ["waypoints", [123], "waypoints must be an array of non-empty strings"],
        ["waypoints", [""], "waypoints must be an array of non-empty strings"],
        ["waypoints", ["   "], "waypoints must be an array of non-empty strings"]
    ])(
        "rejects invalid %s value (%j)",
        async (field, value, expectedError) => {
            const browser = await loginAs(users.hiker);

            const body = validHikeBody({
                [field]: value
            });

            const response = await browser("POST", "/api/hikes", body);

            expect(response.status).toBe(400);

            expect(response.data).toEqual({
                error: expectedError
            });

            expect(await models.Hike.count()).toBe(0);
        }
    );

    // Verifies that hike information is normalized before being persisted.
    it("trims destination, route and waypoints before persistence", async () => {
        const browser = await loginAs(users.hiker);

        const body = validHikeBody({
            destination: "  Monte Viso  ",
            route: "  Via the Chiaretto lake  ",
            waypoints: ["  Viso Mozzo  ", "  Lago Grande di Viso  "]
        });

        const response = await browser("POST", "/api/hikes", body);

        expect(response.status).toBe(201);

        const expectedInformation = {
            destination: "Monte Viso",
            route: "Via the Chiaretto lake",
            waypoints: ["Viso Mozzo", "Lago Grande di Viso"]
        };

        expect(response.data).toMatchObject(expectedInformation);

        const persistedHike = await models.Hike.findByPk(
            response.data.id
        );

        expect(persistedHike).not.toBeNull();

        expect(persistedHike.toJSON()).toMatchObject(expectedInformation);

        expect(await models.Hike.count()).toBe(1);
    });

    // Rejects invalid hike dates and chronological inconsistencies.
    it.each([
        [
            "invalid departure date",
            () => ({ departureTime: "invalid-date" }),
            "departureTime must be a valid date"
        ],
        [
            "invalid expected return date",
            () => ({ expectedReturnTime: "invalid-date" }),
            "expectedReturnTime must be a valid date"
        ],
        [
            "departure in the past",
            () => hikeTimes(-2, 6),
            "departureTime must be in the future"
        ],
        [
            "return before departure",
            () => hikeTimes(6, 2),
            "expectedReturnTime must be after departureTime"
        ],
        [
            "return equal to departure",
            () => hikeTimes(2, 2),
            "expectedReturnTime must be after departureTime"
        ]
    ])(
        "rejects hike registration with %s",
        async (_scenario, overrides, expectedError) => {
            const browser = await loginAs(users.hiker);

            const body = validHikeBody(overrides());

            const response = await browser("POST", "/api/hikes", body);

            expect(response.status).toBe(400);

            expect(response.data).toEqual({
                error: expectedError
            });

            expect(await models.Hike.count()).toBe(0);
        }
    );

    // Rejects all types of overlapping hikes for the same hiker.
    it.each([
        ["partial overlap at the beginning", -1, 1],
        ["partial overlap at the end", 3, 5],
        ["fully contained interval", 1, 3],
        ["fully containing interval", -1, 5],
        ["identical interval", 0, 4]
    ])(
        "rejects hike registration with %s",
        async (_scenario, startOffset, endOffset) => {
            const browser = await loginAs(users.hiker);

            const firstBody = validHikeBody();

            const firstResponse = await browser(
                "POST", "/api/hikes", firstBody
            );

            expect(firstResponse.status).toBe(201);

            const start = firstBody.departureTime.getTime();
            const hour = 60 * 60 * 1000;

            const secondBody = validHikeBody({
                destination: "Monte Viso",
                departureTime: new Date(start + startOffset * hour),
                expectedReturnTime: new Date(start + endOffset * hour)
            });

            const secondResponse = await browser(
                "POST", "/api/hikes", secondBody
            );

            expect(secondResponse.status).toBe(409);

            expect(secondResponse.data).toEqual({
                error: "You already have a hike scheduled during this time"
            });

            // Only the original hike must remain in the database.
            expect(await models.Hike.count()).toBe(1);

            const persistedHike = await models.Hike.findByPk(
                firstResponse.data.id
            );

            expect(persistedHike).not.toBeNull();

            expect(persistedHike.toJSON()).toMatchObject({
                destination: firstBody.destination,
                departureTime: firstBody.departureTime,
                expectedReturnTime: firstBody.expectedReturnTime,
                status: "ONGOING"
            });
        }
    );

    // Allows non-overlapping and adjacent hikes for the same hiker.
    it.each([
        ["before the existing hike", -2, -1],
        ["after the existing hike", 5, 6],
        ["ending exactly when the existing hike starts", -1, 0],
        ["starting exactly when the existing hike ends", 4, 5]
    ])(
        "allows hike registration %s",
        async (_scenario, startOffset, endOffset) => {
            const browser = await loginAs(users.hiker);

            const firstBody = validHikeBody(hikeTimes(4, 8));

            const firstResponse = await browser(
                "POST", "/api/hikes", firstBody
            );

            expect(firstResponse.status).toBe(201);

            const start = firstBody.departureTime.getTime();
            const hour = 60 * 60 * 1000;

            const secondBody = validHikeBody({
                destination: "Monte Viso",
                departureTime: new Date(start + startOffset * hour),
                expectedReturnTime: new Date(start + endOffset * hour)
            });

            const secondResponse = await browser(
                "POST", "/api/hikes", secondBody
            );

            expect(secondResponse.status).toBe(201);
            expect(secondResponse.data.id).not.toBe(firstResponse.data.id);

            const persistedHike = await models.Hike.findByPk(
                secondResponse.data.id
            );

            expect(persistedHike).not.toBeNull();

            expect(persistedHike.toJSON()).toMatchObject({
                hikerId: users.hiker.id,
                destination: secondBody.destination,
                departureTime: secondBody.departureTime,
                expectedReturnTime: secondBody.expectedReturnTime,
                status: "ONGOING"
            });

            expect(await models.Hike.count({
                where: { hikerId: users.hiker.id }
            })).toBe(2);

            expect(await models.Hike.count()).toBe(2);
        }
    );

    // Allows different hikers to register hikes during the same time interval.
    it("allows overlapping hikes belonging to different hikers", async () => {
        const firstBrowser = await loginAs(users.hiker);
        const secondBrowser = await loginAs(users.otherHiker);

        const body = validHikeBody();

        const firstResponse = await firstBrowser(
            "POST", "/api/hikes", body
        );

        expect(firstResponse.status).toBe(201);

        const secondResponse = await secondBrowser(
            "POST", "/api/hikes", body
        );

        expect(secondResponse.status).toBe(201);

        expect(firstResponse.data.hikerId).toBe(users.hiker.id);
        expect(secondResponse.data.hikerId).toBe(users.otherHiker.id);

        expect(secondResponse.data.id).not.toBe(firstResponse.data.id);

        const persistedHikes = await models.Hike.findAll();

        expect(persistedHikes).toHaveLength(2);

        expect(persistedHikes.map(hike => hike.toJSON()))
            .toEqual(expect.arrayContaining([
                expect.objectContaining({
                    hikerId: users.hiker.id,
                    departureTime: body.departureTime,
                    expectedReturnTime: body.expectedReturnTime,
                    status: "ONGOING"
                }),
                expect.objectContaining({
                    hikerId: users.otherHiker.id,
                    departureTime: body.departureTime,
                    expectedReturnTime: body.expectedReturnTime,
                    status: "ONGOING"
                })
            ]));
    });

    // Allows new hikes to overlap previously completed hikes.
    it("allows overlapping hikes when the previous hike is completed", async () => {
        const browser = await loginAs(users.hiker);

        const body = validHikeBody();

        // Register the first hike.
        const firstResponse = await browser(
            "POST", "/api/hikes", body
        );

        expect(firstResponse.status).toBe(201);

        // Confirm safe arrival.
        const closeResponse = await browser(
            "PATCH", `/api/hikes/${firstResponse.data.id}/close`
        );

        expect(closeResponse.status).toBe(200);
        expect(closeResponse.data.status).toBe("RETURNED");

        // Register another hike during the same time interval.
        const secondResponse = await browser(
            "POST", "/api/hikes", body
        );

        expect(secondResponse.status).toBe(201);
        expect(secondResponse.data.status).toBe("ONGOING");

        expect(secondResponse.data.id).not.toBe(firstResponse.data.id);

        // Verify that both hikes are correctly persisted.
        const completedHike = await models.Hike.findByPk(
            firstResponse.data.id
        );

        const newHike = await models.Hike.findByPk(
            secondResponse.data.id
        );

        expect(completedHike.status).toBe("RETURNED");

        expect(newHike.toJSON()).toMatchObject({
            hikerId: users.hiker.id,
            departureTime: body.departureTime,
            expectedReturnTime: body.expectedReturnTime,
            status: "ONGOING"
        });

        expect(await models.Hike.count()).toBe(2);

        expect(await models.Hike.count({
            where: {
                hikerId: users.hiker.id,
                status: "ONGOING"
            }
        })).toBe(1);
    });

    // Prevents concurrent requests from registering overlapping hikes.
    it("allows only one concurrent overlapping hike registration", async () => {
        const firstBrowser = await loginAs(users.hiker);
        const secondBrowser = await loginAs(users.hiker);

        const body = validHikeBody();

        const [firstResponse, secondResponse] = await Promise.all([
            firstBrowser("POST", "/api/hikes", body),
            secondBrowser("POST", "/api/hikes", body)
        ]);

        const responses = [firstResponse, secondResponse];

        expect(responses.map(response => response.status).sort())
            .toEqual([201, 409]);

        const successResponse = responses.find(
            response => response.status === 201
        );

        const conflictResponse = responses.find(
            response => response.status === 409
        );

        expect(conflictResponse.data).toEqual({
            error: "You already have a hike scheduled during this time"
        });

        // Only one hike must have been persisted.
        expect(await models.Hike.count()).toBe(1);

        const persistedHike = await models.Hike.findByPk(
            successResponse.data.id
        );

        expect(persistedHike).not.toBeNull();

        expect(persistedHike.toJSON()).toMatchObject({
            hikerId: users.hiker.id,
            destination: body.destination,
            departureTime: body.departureTime,
            expectedReturnTime: body.expectedReturnTime,
            status: "ONGOING"
        });
    });

    // Prevents unauthenticated users from registering hikes.
    it("rejects unauthenticated hike registrations", async () => {
        const browser = createBrowser(baseUrl);

        const response = await browser(
            "POST", "/api/hikes", validHikeBody()
        );

        expect(response.status).toBe(401);

        expect(response.data).toEqual({
            error: "Unauthorized: Authentication required"
        });

        expect(await models.Hike.count()).toBe(0);
    });

    // Prevents staff members from registering hikes.
    it.each(["employee", "warden"])(
        "rejects hike registrations by %s",
        async (role) => {
            const browser = await loginAs(users[role]);

            const response = await browser(
                "POST", "/api/hikes", validHikeBody()
            );

            expect(response.status).toBe(403);

            expect(response.data).toEqual({
                error: "Forbidden: Insufficient permissions"
            });

            expect(await models.Hike.count()).toBe(0);
        }
    );

    // Prevents registration before a mandatory password change.
    it("rejects hike registration when a password change is required", async () => {
        const browser = await loginAs(users.pendingHiker);

        const response = await browser(
            "POST", "/api/hikes", validHikeBody()
        );

        expect(response.status).toBe(403);

        expect(response.data).toEqual({
            error: "You must change your password before continuing",
            code: "PASSWORD_CHANGE_REQUIRED"
        });

        expect(await models.Hike.count()).toBe(0);
    });

    // Ensures registered hikes can only be retrieved by their respective owners.
    it("allows hikers to retrieve their own registered hikes", async () => {
        const firstBrowser = await loginAs(users.hiker);
        const secondBrowser = await loginAs(users.otherHiker);

        const firstBody = validHikeBody();

        const secondBody = validHikeBody({
            destination: "Monte Viso"
        });

        const firstResponse = await firstBrowser(
            "POST", "/api/hikes", firstBody
        );

        const secondResponse = await secondBrowser(
            "POST", "/api/hikes", secondBody
        );

        expect(firstResponse.status).toBe(201);
        expect(secondResponse.status).toBe(201);

        const firstHikes = await firstBrowser(
            "GET", "/api/hikes/mine"
        );

        const secondHikes = await secondBrowser(
            "GET", "/api/hikes/mine"
        );

        expect(firstHikes.status).toBe(200);
        expect(secondHikes.status).toBe(200);

        expect(firstHikes.data).toHaveLength(1);
        expect(secondHikes.data).toHaveLength(1);

        expect(firstHikes.data[0]).toEqual(firstResponse.data);
        expect(secondHikes.data[0]).toEqual(secondResponse.data);

        expect(await models.Hike.count()).toBe(2);
    });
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

// MH-156: a hiker can cancel a hike that has not started yet
describe("PATCH /api/hikes/:id/cancel", () => {
  it("requires an authenticated hiker", async () => {
    const hike = await createHike(users.hiker.id);

    expect((await createBrowser(baseUrl)("PATCH", `/api/hikes/${hike.id}/cancel`)).status).toBe(401);
    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it.each(["employee", "warden"])("rejects the %s role", async (role) => {
    const hike = await createHike(users.hiker.id);

    const response = await (await loginAs(users[role]))("PATCH", `/api/hikes/${hike.id}/cancel`);

    expect(response.status).toBe(403);
    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("requires the hiker to have changed their password", async () => {
    const hike = await createHike(users.pendingHiker.id);

    const response = await (await loginAs(users.pendingHiker))("PATCH", `/api/hikes/${hike.id}/cancel`);

    expect(response.status).toBe(403);
    expect(response.data.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it("cancels the hiker's own hike that has not started yet", async () => {
    const hike = await createHike(users.hiker.id, { departureHours: 3, returnHours: 8 });

    const response = await (await loginAs(users.hiker))("PATCH", `/api/hikes/${hike.id}/cancel`);

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({ id: hike.id, hikerId: users.hiker.id, status: "CANCELLED" });
    expect((await models.Hike.findByPk(hike.id)).status).toBe("CANCELLED");
  });

  it("rejects cancelling a hike that has already started", async () => {
    const hike = await createHike(users.hiker.id, { departureHours: -1, returnHours: 3 });

    const response = await (await loginAs(users.hiker))("PATCH", `/api/hikes/${hike.id}/cancel`);

    expect(response.status).toBe(409);
    expect(response.data.error).toBe("Hike has already started: confirm your safe arrival instead");
    expect((await models.Hike.findByPk(hike.id)).status).toBe("ONGOING");
  });

  it.each(["RETURNED", "CANCELLED"])("rejects cancelling a hike that is already %s", async (status) => {
    const hike = await createHike(users.hiker.id, { status });

    const response = await (await loginAs(users.hiker))("PATCH", `/api/hikes/${hike.id}/cancel`);

    expect(response.status).toBe(409);
    expect(response.data.error).toBe("Hike is already closed");
    expect((await models.Hike.findByPk(hike.id)).status).toBe(status);
  });

  it("does not let a hiker cancel another hiker's hike", async () => {
    const otherHike = await createHike(users.otherHiker.id);

    const response = await (await loginAs(users.hiker))("PATCH", `/api/hikes/${otherHike.id}/cancel`);

    expect(response.status).toBe(404);
    expect((await models.Hike.findByPk(otherHike.id)).status).toBe("ONGOING");
  });

  it("returns 404 for a hike that does not exist and 400 for an invalid id", async () => {
    const browser = await loginAs(users.hiker);

    expect((await browser("PATCH", "/api/hikes/9999/cancel")).status).toBe(404);
    expect((await browser("PATCH", "/api/hikes/abc/cancel")).status).toBe(400);
    expect((await browser("PATCH", "/api/hikes/0/cancel")).status).toBe(400);
  });

  it("cannot cancel a hike that was already marked as returned (and vice versa)", async () => {
    const browser = await loginAs(users.hiker);
    const hike = await createHike(users.hiker.id);

    expect((await browser("PATCH", `/api/hikes/${hike.id}/cancel`)).status).toBe(200);
    expect((await browser("PATCH", `/api/hikes/${hike.id}/close`)).status).toBe(409);
    expect((await models.Hike.findByPk(hike.id)).status).toBe("CANCELLED");
  });

  it("frees the time window: a cancelled hike no longer blocks an overlapping registration", async () => {
    const browser = await loginAs(users.hiker);
    const hike = await createHike(users.hiker.id, { departureHours: 2, returnHours: 6 });
    const overlapping = { destination: "Lago Chiaretto", ...hikeTimes(3, 5) };

    expect((await browser("POST", "/api/hikes", overlapping)).status).toBe(409);
    expect((await browser("PATCH", `/api/hikes/${hike.id}/cancel`)).status).toBe(200);
    expect((await browser("POST", "/api/hikes", overlapping)).status).toBe(201);
  });

  it("keeps cancelled hikes in the hiker's own list", async () => {
    const browser = await loginAs(users.hiker);
    const hike = await createHike(users.hiker.id);
    await browser("PATCH", `/api/hikes/${hike.id}/cancel`);

    const response = await browser("GET", "/api/hikes/mine");

    expect(response.status).toBe(200);
    expect(response.data).toEqual([expect.objectContaining({ id: hike.id, status: "CANCELLED" })]);
  });
});
