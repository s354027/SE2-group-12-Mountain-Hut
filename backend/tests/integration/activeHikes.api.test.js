// MH-127 — integration tests for MH-21 "View active hikes":
// staff (employee or warden) see every hiker currently registered as being
// on a hike, with destination, route and intermediate points, so they can
// monitor expected return times.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser, login } from "../helpers/apiBrowser.js";

const tempDir = mkdtempSync(join(tmpdir(), "mh-active-hikes-api-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

const { default: app } = await import("../../src/app.js");
const { sequelize, models } = await import("../../src/db/index.js");
const { hashPassword } = await import("../../src/services/authService.js");

const PASSWORD = "active-hikes-password";
const HOUR = 60 * 60 * 1000;

const USERS = {
  hiker: {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "active-hiker-one@test.it",
    phone: "+39 333 1234567",
    emergencyContact: "Charles Babbage +39 333 7654321",
    notes: "registered mountain guide",
    role: "HIKER",
  },
  otherHiker: {
    firstName: "Grace",
    lastName: "Hopper",
    email: "active-hiker-two@test.it",
    role: "HIKER",
  },
  employee: {
    firstName: "Employee",
    lastName: "One",
    email: "active-employee@test.it",
    role: "EMPLOYEE",
  },
  warden: {
    firstName: "Warden",
    lastName: "One",
    email: "active-warden@test.it",
    role: "WARDEN",
  },
};

let server;
let baseUrl;
let users;

function loginAs(user) {
  return login(baseUrl, user.email, PASSWORD);
}

async function getActiveHikesAs(user) {
  const browser = await loginAs(user);
  return browser("GET", "/api/hikes/active");
}

async function createHike(hikerId, options = {}) {
  const now = Date.now();
  return models.Hike.create({
    hikerId,
    destination: options.destination ?? "Rifugio Gastaldi",
    route: options.route ?? null,
    waypoints: options.waypoints ?? [],
    departureTime: new Date(now + (options.departureHours ?? -1) * HOUR),
    expectedReturnTime: new Date(now + (options.returnHours ?? 4) * HOUR),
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

describe("GET /api/hikes/active — access", () => {
  it("requires authentication", async () => {
    await createHike(users.hiker.id);

    const response = await createBrowser(baseUrl)("GET", "/api/hikes/active");

    expect(response.status).toBe(401);
  });

  it("is forbidden to hikers", async () => {
    await createHike(users.hiker.id);

    const response = await getActiveHikesAs(users.hiker);

    expect(response.status).toBe(403);
  });

  it("is available to employees", async () => {
    await createHike(users.hiker.id);

    const response = await getActiveHikesAs(users.employee);

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
  });

  it("is available to the warden, who can perform employee functions", async () => {
    await createHike(users.hiker.id);

    const response = await getActiveHikesAs(users.warden);

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
  });
});

describe("GET /api/hikes/active — content", () => {
  it("returns an empty list when nobody is on a hike", async () => {
    const response = await getActiveHikesAs(users.employee);

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it("returns only ongoing hikes, not the ones already completed", async () => {
    const ongoing = await createHike(users.hiker.id, { destination: "Colle del Nivolet" });
    await createHike(users.hiker.id, { destination: "Lago Chiaretto", status: "RETURNED" });

    const response = await getActiveHikesAs(users.employee);

    expect(response.status).toBe(200);
    expect(response.data.map((hike) => hike.id)).toEqual([ongoing.id]);
    expect(response.data[0].status).toBe("ONGOING");
  });

  // MH-156: a hike cancelled by the hiker before departure is no longer monitored
  it("does not return hikes cancelled by the hiker", async () => {
    const ongoing = await createHike(users.hiker.id, { destination: "Colle del Nivolet" });
    await createHike(users.hiker.id, { destination: "Lago Chiaretto", status: "CANCELLED" });

    const response = await getActiveHikesAs(users.employee);

    expect(response.status).toBe(200);
    expect(response.data.map((hike) => hike.id)).toEqual([ongoing.id]);
  });

  it("includes destination, route, intermediate points and times of each hike", async () => {
    const hike = await createHike(users.hiker.id, {
      destination: "Monte Viso",
      route: "via the Chiaretto lake",
      waypoints: ["Viso Mozzo", "Quintino Sella hut"],
      departureHours: -2,
      returnHours: 5,
    });

    const response = await getActiveHikesAs(users.employee);
    const [returned] = response.data;

    expect(response.status).toBe(200);
    expect(returned).toMatchObject({
      id: hike.id,
      hikerId: users.hiker.id,
      destination: "Monte Viso",
      route: "via the Chiaretto lake",
      waypoints: ["Viso Mozzo", "Quintino Sella hut"],
      status: "ONGOING",
    });
    expect(new Date(returned.departureTime).getTime()).toBe(hike.departureTime.getTime());
    expect(new Date(returned.expectedReturnTime).getTime()).toBe(hike.expectedReturnTime.getTime());
  });

  it("includes the hiker's contact and emergency details without sensitive data", async () => {
    await createHike(users.hiker.id);

    const response = await getActiveHikesAs(users.employee);
    const { hiker } = response.data[0];

    expect(hiker).toEqual({
      id: users.hiker.id,
      firstName: "Ada",
      lastName: "Lovelace",
      email: "active-hiker-one@test.it",
      phone: "+39 333 1234567",
      emergencyContact: "Charles Babbage +39 333 7654321",
    });
    expect(hiker).not.toHaveProperty("passwordHash");
    expect(hiker).not.toHaveProperty("role");
    expect(hiker).not.toHaveProperty("mustChangePassword");
    expect(hiker).not.toHaveProperty("notes");
  });

  it("returns a null route and no intermediate points when they were not provided", async () => {
    await createHike(users.otherHiker.id);

    const response = await getActiveHikesAs(users.employee);

    expect(response.data[0]).toMatchObject({ route: null, waypoints: [] });
    expect(response.data[0].hiker).toMatchObject({ phone: null, emergencyContact: null });
  });

  it("lists the hikes of every hiker", async () => {
    await createHike(users.hiker.id, { destination: "Monte Viso" });
    await createHike(users.otherHiker.id, { destination: "Punta Gnifetti" });

    const response = await getActiveHikesAs(users.employee);

    expect(response.data).toHaveLength(2);
    expect(response.data.map((hike) => hike.hiker.email).sort()).toEqual([
      "active-hiker-one@test.it",
      "active-hiker-two@test.it",
    ]);
  });

  it("sorts hikes by expected return time, soonest first", async () => {
    const late = await createHike(users.hiker.id, { destination: "Late", returnHours: 8 });
    const soon = await createHike(users.otherHiker.id, { destination: "Soon", returnHours: 1 });
    const middle = await createHike(users.hiker.id, { destination: "Middle", returnHours: 3 });

    const response = await getActiveHikesAs(users.employee);

    expect(response.data.map((hike) => hike.id)).toEqual([soon.id, middle.id, late.id]);
  });

  it("keeps hikes whose expected return time has already passed", async () => {
    const overdue = await createHike(users.hiker.id, {
      destination: "Overdue",
      departureHours: -8,
      returnHours: -2,
    });
    const onTrack = await createHike(users.otherHiker.id, { destination: "On track", returnHours: 2 });

    const response = await getActiveHikesAs(users.employee);

    // Overdue hikers are the most urgent to monitor, so they come first.
    expect(response.data.map((hike) => hike.id)).toEqual([overdue.id, onTrack.id]);
  });
});

describe("GET /api/hikes/active — flow through the API", () => {
  it("shows a hike registered by a hiker until they confirm safe arrival", async () => {
    const hikerBrowser = await loginAs(users.hiker);
    const staffBrowser = await loginAs(users.employee);
    const departureTime = new Date(Date.now() + HOUR).toISOString();
    const expectedReturnTime = new Date(Date.now() + 6 * HOUR).toISOString();

    const created = await hikerBrowser("POST", "/api/hikes", {
      destination: "Rifugio Quintino Sella",
      route: "via the Chiaretto lake",
      waypoints: ["Viso Mozzo"],
      departureTime,
      expectedReturnTime,
    });
    expect(created.status).toBe(201);

    const whileHiking = await staffBrowser("GET", "/api/hikes/active");
    expect(whileHiking.status).toBe(200);
    expect(whileHiking.data).toHaveLength(1);
    expect(whileHiking.data[0]).toMatchObject({
      id: created.data.id,
      destination: "Rifugio Quintino Sella",
      route: "via the Chiaretto lake",
      waypoints: ["Viso Mozzo"],
      departureTime,
      expectedReturnTime,
      hiker: { id: users.hiker.id, firstName: "Ada", lastName: "Lovelace" },
    });

    const closed = await hikerBrowser("PATCH", `/api/hikes/${created.data.id}/close`);
    expect(closed.status).toBe(200);

    const afterReturn = await staffBrowser("GET", "/api/hikes/active");
    expect(afterReturn.status).toBe(200);
    expect(afterReturn.data).toEqual([]);
  });
});
