import { afterAll, describe, expect, it } from "vitest";
import { Sequelize } from "sequelize";
import { defineHike } from "../../src/models/Hike.js";
import { defineHikePartyMember } from "../../src/models/HikePartyMember.js";

// build() and validate() never touch the database, so an in-memory
// connection that is never synced is enough to exercise the model.
const sequelize = new Sequelize({ dialect: "sqlite", storage: ":memory:", logging: false });
const Hike = defineHike(sequelize);
const HikePartyMember = defineHikePartyMember(sequelize);

afterAll(async () => {
  await sequelize.close();
});

function buildHike(overrides = {}) {
  return Hike.build({
    hikerId: 1,
    destination: "Rifugio Quintino Sella",
    route: "via the Chiaretto lake",
    waypoints: ["Viso Mozzo"],
    departureTime: new Date("2030-07-14T06:00:00.000Z"),
    expectedReturnTime: new Date("2030-07-14T18:00:00.000Z"),
    ...overrides,
  });
}

describe("Hike model (MH-20)", () => {
  describe("waypoints", () => {
    it("stores the intermediate passage points as JSON and reads them back as an array", () => {
      const hike = buildHike({ waypoints: ["Lago Grande di Viso", "Viso Mozzo"] });

      expect(hike.getDataValue("waypoints")).toBe('["Lago Grande di Viso","Viso Mozzo"]');
      expect(hike.waypoints).toEqual(["Lago Grande di Viso", "Viso Mozzo"]);
    });

    it.each([
      ["an empty array", []],
      ["null", null],
      ["a non-array value", "Viso Mozzo"],
    ])("stores no waypoints for %s and reads them back as an empty array", (_label, waypoints) => {
      const hike = buildHike({ waypoints });

      expect(hike.getDataValue("waypoints")).toBeNull();
      expect(hike.waypoints).toEqual([]);
    });

    it("returns an empty array when waypoints are omitted", () => {
      const hike = buildHike({ waypoints: undefined });

      expect(hike.waypoints).toEqual([]);
    });
  });

  describe("status", () => {
    it("starts as ONGOING when a hike is registered", async () => {
      const hike = buildHike();

      expect(hike.status).toBe("ONGOING");
      await expect(hike.validate()).resolves.toBeDefined();
    });

    it("accepts RETURNED", async () => {
      await expect(buildHike({ status: "RETURNED" }).validate()).resolves.toBeDefined();
    });

    // MH-156: a hike withdrawn by the hiker before departure
    it("accepts CANCELLED", async () => {
      await expect(buildHike({ status: "CANCELLED" }).validate()).resolves.toBeDefined();
    });

    it("rejects an unknown status", async () => {
      await expect(buildHike({ status: "LOST" }).validate()).rejects.toThrow();
    });
  });

  describe("required information", () => {
    it.each(["hikerId", "destination", "departureTime", "expectedReturnTime"])(
      "rejects a hike without %s",
      async (field) => {
        await expect(buildHike({ [field]: null }).validate()).rejects.toThrow(field);
      },
    );

    it("accepts a hike without a route", async () => {
      const hike = buildHike({ route: null, waypoints: [] });

      await expect(hike.validate()).resolves.toBeDefined();
      expect(hike.route).toBeNull();
    });
  });

  // MH-23: the party size counts everyone, including the registering hiker
  describe("partySize", () => {
    it("is optional", async () => {
      const hike = buildHike();

      await expect(hike.validate()).resolves.toBeDefined();
      expect(hike.partySize ?? null).toBeNull();
    });

    it("accepts a positive integer", async () => {
      await expect(buildHike({ partySize: 3 }).validate()).resolves.toBeDefined();
    });

    it.each([0, -2, 1.5])("rejects %s", async (partySize) => {
      await expect(buildHike({ partySize }).validate()).rejects.toThrow();
    });
  });
});

describe("HikePartyMember model (MH-23)", () => {
  function buildMember(overrides = {}) {
    return HikePartyMember.build({ hikeId: 1, firstName: "Anna", lastName: "Rossi", ...overrides });
  }

  it("requires name and surname, the phone number is optional", async () => {
    const member = buildMember();

    await expect(member.validate()).resolves.toBeDefined();
    expect(member.phone ?? null).toBeNull();
  });

  it("accepts a phone number", async () => {
    await expect(buildMember({ phone: "+39 333 1234567" }).validate()).resolves.toBeDefined();
  });

  it.each(["hikeId", "firstName", "lastName"])("rejects a member without %s", async (field) => {
    await expect(buildMember({ [field]: null }).validate()).rejects.toThrow(field);
  });

  it.each(["firstName", "lastName"])("rejects an empty %s", async (field) => {
    await expect(buildMember({ [field]: "" }).validate()).rejects.toThrow(field);
  });

  it("has no notes field", () => {
    expect(HikePartyMember.getAttributes()).not.toHaveProperty("notes");
    expect(HikePartyMember.getAttributes()).not.toHaveProperty("name");
  });
});
