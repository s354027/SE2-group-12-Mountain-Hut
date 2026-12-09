import { afterAll, describe, expect, it } from "vitest";
import { Sequelize } from "sequelize";
import { defineHike } from "../../src/models/Hike.js";

// build() and validate() never touch the database, so an in-memory
// connection that is never synced is enough to exercise the model.
const sequelize = new Sequelize({ dialect: "sqlite", storage: ":memory:", logging: false });
const Hike = defineHike(sequelize);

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
});
