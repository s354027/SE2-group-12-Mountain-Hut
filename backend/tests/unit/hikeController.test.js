import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { Op, Transaction } from "sequelize";
import { createHikeController, MAX_HIKE_PARTY_SIZE } from "../../src/controllers/hikeController.js";

const { findAll, findOne, create, findByPk, update, bulkCreate, destroy, transaction } = vi.hoisted(() => ({
  findAll: vi.fn(),
  findOne: vi.fn(),
  create: vi.fn(),
  findByPk: vi.fn(),
  update: vi.fn(),
  bulkCreate: vi.fn(),
  destroy: vi.fn(),
  transaction: vi.fn((_options, callback) => callback({})),
}));

const mockRes = () => {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
};

const mockReq = ({ body = undefined, params = {}, sessionUserId = 1 } = {}) => ({
  body,
  params,
  session: { user: { id: sessionUserId } },
});

const mockUserModel = {};
const mockHikePartyMemberModel = { bulkCreate, destroy };

const { getActiveHikes, createHike, getMyHikes, closeHike, cancelHike, updateHikeParty } = createHikeController({
  Hike: { findAll, findOne, create, findByPk, update },
  User: mockUserModel,
  HikePartyMember: mockHikePartyMemberModel,
  sequelize: { transaction },
});

const partyMembersOrder = [{ model: mockHikePartyMemberModel, as: "partyMembers" }, "id", "ASC"];

function futureDate(hoursFromNow) {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

describe("Hike Controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findOne.mockResolvedValue(null);
    transaction.mockImplementation((_options, callback) => callback({}));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("getActiveHikes", () => {
    it("returns only ongoing hikes sorted by expected return time", async () => {
      const hikes = [
        { id: 1, destination: "Rifugio Gastaldi", status: "ONGOING" },
        { id: 2, destination: "Rifugio Vittorio Sella", status: "ONGOING" },
      ];
      findAll.mockResolvedValue(hikes);
      const req = mockReq();
      const res = mockRes();

      await getActiveHikes(req, res);

      expect(findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: "ONGOING" },
          order: [["expectedReturnTime", "ASC"], partyMembersOrder],
        }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(hikes);
    });

    it("includes the hiker's identity, contacts and party in the query", async () => {
      findAll.mockResolvedValue([]);
      const req = mockReq();
      const res = mockRes();

      await getActiveHikes(req, res);

      const call = findAll.mock.calls[0][0];
      expect(call.include).toEqual([
        expect.objectContaining({
          as: "hiker",
          attributes: ["id", "firstName", "lastName", "phone", "email", "emergencyContact"],
        }),
        {
          model: mockHikePartyMemberModel,
          as: "partyMembers",
          attributes: ["id", "firstName", "lastName", "phone"],
        },
      ]);

      expect(call.include[0].model).toBe(mockUserModel);
    });

    it("returns 500 when the query fails", async () => {
      findAll.mockRejectedValue(new Error("db down"));
      const req = mockReq();
      const res = mockRes();

      await getActiveHikes(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to retrieve active hikes" });
    });

    it("returns an empty array when there are no active hikes", async () => {
      findAll.mockResolvedValue([]);

      const req = mockReq();
      const res = mockRes();

      await getActiveHikes(req, res);

      expect(findAll).toHaveBeenCalledTimes(1);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([]);
   }); 
  });

  describe("createHike", () => {
    it("rejects a non-object body", async () => {
      const req = mockReq({ body: "not an object" });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid request body" });
      expect(create).not.toHaveBeenCalled();
    });

    it("rejects a non-string route", async () => {
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: 123,
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid route" });
      expect(create).not.toHaveBeenCalled();
    });

    it("rejects waypoints that aren't an array of non-empty strings", async () => {
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          waypoints: ["  "],
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "waypoints must be an array of non-empty strings" });
      expect(create).not.toHaveBeenCalled();
    });

    it("allows an optional route and treats null waypoints as empty", async () => {
      create.mockResolvedValue({ id: 1 });
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: null,
          waypoints: null,
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ route: null, waypoints: [] }),
        expect.objectContaining({ transaction: expect.any(Object) }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("normalizes a whitespace-only route to null", async () => {
      create.mockResolvedValue({ id: 1 });
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "   ",
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ route: null }),
        expect.objectContaining({ transaction: expect.any(Object) }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("trims route and each waypoint before persisting them", async () => {
      create.mockResolvedValue({ id: 1 });
      const req = mockReq({
        body: {
          destination: "  Rifugio Gastaldi  ",
          route: "  Via normale  ",
          waypoints: [" Lago delle Rocce "],
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          waypoints: ["Lago delle Rocce"],
        }),
        expect.objectContaining({ transaction: expect.any(Object) }),
      );
    });

    it.each([
      ["departureTime", "departureTime must be a valid date"],
      ["expectedReturnTime", "expectedReturnTime must be a valid date"],
    ])("rejects an invalid %s", async (dateField, errorMessage) => {
      const body = {
        destination: "Rifugio Gastaldi",
        route: "Via normale",
        departureTime: futureDate(2),
        expectedReturnTime: futureDate(5),
      };
      body[dateField] = "not-a-date";
      const req = mockReq({ body });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: errorMessage });
      expect(create).not.toHaveBeenCalled();
    });

    it("rejects a departureTime that is not in the future", async () => {
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          departureTime: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          expectedReturnTime: futureDate(3),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "departureTime must be in the future" });
      expect(create).not.toHaveBeenCalled();
    });

    it("rejects an expectedReturnTime before departureTime", async () => {
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          departureTime: futureDate(5),
          expectedReturnTime: futureDate(2),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "expectedReturnTime must be after departureTime" });
      expect(create).not.toHaveBeenCalled();
    });

    it("rejects a missing destination", async () => {
      const req = mockReq({
        body: { departureTime: futureDate(2), expectedReturnTime: futureDate(5) },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "destination is required" });
      expect(create).not.toHaveBeenCalled();
    });

    it("creates the hike for the authenticated hiker on valid input", async () => {
      const departureTime = futureDate(2);
      const expectedReturnTime = futureDate(6);
      const created = { id: 1 };
      create.mockResolvedValue(created);
      findByPk.mockResolvedValue(created);

      const req = mockReq({
        sessionUserId: 42,
        body: {
          destination: "Rifugio Gastaldi",
          route: "Pian della Mussa - Rifugio Gastaldi",
          waypoints: ["Lago delle Rocce"],
          departureTime,
          expectedReturnTime,
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          hikerId: 42,
          destination: "Rifugio Gastaldi",
          route: "Pian della Mussa - Rifugio Gastaldi",
          waypoints: ["Lago delle Rocce"],
        }),
        expect.objectContaining({ transaction: expect.any(Object) }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(created);
    });

    it("rejects a hike that overlaps one already planned by the hiker", async () => {
      findOne.mockResolvedValue({ id: 8 });
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ hikerId: 1, status: "ONGOING" }),
          transaction: expect.any(Object),
        }),
      );
      expect(create).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        error: "You already have a hike scheduled during this time",
      });
    });

    it("returns 500 when creation fails", async () => {
      create.mockRejectedValue(new Error("db down"));
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to register hike" });
    });

    it("returns 400 when the model rejects the data with a validation error", async () => {
      const validationError = new Error("validation failed");
      validationError.name = "SequelizeValidationError";
      create.mockRejectedValue(validationError);
      const req = mockReq({
        body: {
          destination: "Rifugio Gastaldi",
          route: "Via normale",
          departureTime: futureDate(2),
          expectedReturnTime: futureDate(5),
        },
      });
      const res = mockRes();

      await createHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid hike data" });
    });
  });

  describe("getMyHikes", () => {
    it("returns only the authenticated hiker's hikes, newest departure first", async () => {
      const hikes = [{ id: 1, hikerId: 7 }];
      findAll.mockResolvedValue(hikes);
      const req = mockReq({ sessionUserId: 7 });
      const res = mockRes();

      await getMyHikes(req, res);

      expect(findAll).toHaveBeenCalledWith({
        where: { hikerId: 7 },
        include: [{
          model: mockHikePartyMemberModel,
          as: "partyMembers",
          attributes: ["id", "firstName", "lastName", "phone"],
        }],
        order: [["departureTime", "DESC"], partyMembersOrder],
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(hikes);
    });

    it("returns 500 when the query fails", async () => {
      findAll.mockRejectedValue(new Error("db down"));
      const req = mockReq();
      const res = mockRes();

      await getMyHikes(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to retrieve hikes" });
    });
  });

  describe("closeHike", () => {
    function mockHike({ hikerId = 7, status = "ONGOING" } = {}) {
      return { hikerId, status };
    }

    it("rejects a non-numeric id", async () => {
      const req = mockReq({ params: { id: "abc" } });
      const res = mockRes();

      await closeHike(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid hike id" });
      expect(update).not.toHaveBeenCalled();
    });

    it("closes the hiker's own ongoing hike atomically", async () => {
      const hike = mockHike({ hikerId: 7, status: "RETURNED" });
      update.mockResolvedValue([1]);
      findByPk.mockResolvedValue(hike);
      const req = mockReq({ params: { id: "1" }, sessionUserId: 7 });
      const res = mockRes();

      await closeHike(req, res);

      expect(update).toHaveBeenCalledWith(
        { status: "RETURNED" },
        { where: { id: 1, hikerId: 7, status: "ONGOING" } },
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(hike);
    });

    it("returns 404 when the hike doesn't exist", async () => {
      update.mockResolvedValue([0]);
      findByPk.mockResolvedValue(null);
      const req = mockReq({ params: { id: "1" }, sessionUserId: 7 });
      const res = mockRes();

      await closeHike(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
    });

    it("returns 404 when the hike belongs to another hiker", async () => {
      update.mockResolvedValue([0]);
      findByPk.mockResolvedValue(mockHike({ hikerId: 99 }));
      const req = mockReq({ params: { id: "1" }, sessionUserId: 7 });
      const res = mockRes();

      await closeHike(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
    });

    it("returns 409 when the hike is already closed", async () => {
      update.mockResolvedValue([0]);
      findByPk.mockResolvedValue(mockHike({ hikerId: 7, status: "RETURNED" }));
      const req = mockReq({ params: { id: "1" }, sessionUserId: 7 });
      const res = mockRes();

      await closeHike(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike is already closed" });
    });

    it("returns 500 when the query fails", async () => {
      update.mockRejectedValue(new Error("db down"));
      const req = mockReq({ params: { id: "1" } });
      const res = mockRes();

      await closeHike(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to close hike" });
    });
  
    it.each(["0", "-1", "1.5", "9007199254740992"])(
        "rejects invalid hike id %s",
        async (id) => {
            const req = mockReq({
                params: { id },
                sessionUserId: 7
            });

            const res = mockRes();

            await closeHike(req, res);

            expect(res.status).toHaveBeenCalledWith(400);

            expect(res.json).toHaveBeenCalledWith({
                error: "Invalid hike id"
            });

            expect(update).not.toHaveBeenCalled();
            expect(findByPk).not.toHaveBeenCalled();
        }
    );
  });
});

describe("Hike Controller - register a hike (MH-20) edge cases", () => {
  function validHikeBody(overrides = {}) {
    return {
      destination: "Rifugio Quintino Sella",
      route: "via the Chiaretto lake",
      waypoints: ["Viso Mozzo"],
      departureTime: futureDate(2),
      expectedReturnTime: futureDate(6),
      ...overrides,
    };
  }

  async function submit(body, sessionUserId = 1) {
    const req = mockReq({ body, sessionUserId });
    const res = mockRes();
    await createHike(req, res);
    return res;
  }

  function expectRejected(res, error) {
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error });
    // Invalid input never reaches the database.
    expect(transaction).not.toHaveBeenCalled();
    expect(findOne).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    findOne.mockResolvedValue(null);
    create.mockResolvedValue({ id: 1 });
    transaction.mockImplementation((_options, callback) => callback({}));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("request validation", () => {
    it.each([
      ["null", null],
      ["an array", []],
      ["missing", undefined],
    ])("rejects a body that is %s", async (_label, body) => {
      expectRejected(await submit(body), "Invalid request body");
    });

    it.each([
      ["a number", 123],
      ["whitespace only", "   "],
      ["an empty string", ""],
    ])("rejects a destination that is %s", async (_label, destination) => {
      expectRejected(await submit(validHikeBody({ destination })), "destination is required");
    });

    it.each([
      ["a plain string", "Viso Mozzo"],
      ["an array with a non-string", [42]],
      ["an array with an empty string", ["Viso Mozzo", ""]],
    ])("rejects waypoints given as %s", async (_label, waypoints) => {
      expectRejected(
        await submit(validHikeBody({ waypoints })),
        "waypoints must be an array of non-empty strings",
      );
    });

    it.each([
      ["departureTime", "departureTime must be a valid date"],
      ["expectedReturnTime", "expectedReturnTime must be a valid date"],
    ])("rejects a missing %s", async (field, error) => {
      const body = validHikeBody();
      delete body[field];

      expectRejected(await submit(body), error);
    });

    it("rejects an expectedReturnTime equal to departureTime", async () => {
      const departureTime = futureDate(3);

      expectRejected(
        await submit(validHikeBody({ departureTime, expectedReturnTime: departureTime })),
        "expectedReturnTime must be after departureTime",
      );
    });

    it("rejects a hike departing exactly now (must register before it starts)", async () => {
      const now = new Date("2030-07-14T08:00:00.000Z");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now);

      expectRejected(
        await submit(validHikeBody({
          departureTime: now.toISOString(),
          expectedReturnTime: "2030-07-14T12:00:00.000Z",
        })),
        "departureTime must be in the future",
      );
    });

    it("accepts a hike departing one millisecond from now", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2030-07-14T08:00:00.000Z"));

      const res = await submit(validHikeBody({
        departureTime: "2030-07-14T08:00:00.001Z",
        expectedReturnTime: "2030-07-14T12:00:00.000Z",
      }));

      expect(res.status).toHaveBeenCalledWith(201);
    });
  });

  describe("optional hike information", () => {
    it("stores no route and no waypoints when they are omitted", async () => {
      const body = validHikeBody();
      delete body.route;
      delete body.waypoints;

      const res = await submit(body);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ route: null, waypoints: [] }),
        expect.any(Object),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("keeps every intermediate passage point in order", async () => {
      await submit(validHikeBody({ waypoints: ["Lago Grande di Viso", " Viso Mozzo "] }));

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ waypoints: ["Lago Grande di Viso", "Viso Mozzo"] }),
        expect.any(Object),
      );
    });
  });

  describe("persistence", () => {
    it("passes departure and expected return to the model as Date objects", async () => {
      const departureTime = futureDate(2);
      const expectedReturnTime = futureDate(6);

      await submit(validHikeBody({ departureTime, expectedReturnTime }));

      const [attributes] = create.mock.calls[0];
      expect(attributes.departureTime).toBeInstanceOf(Date);
      expect(attributes.expectedReturnTime).toBeInstanceOf(Date);
      expect(attributes.departureTime.toISOString()).toBe(departureTime);
      expect(attributes.expectedReturnTime.toISOString()).toBe(expectedReturnTime);
    });

    it("always registers the hike for the session hiker, ignoring hikerId and status in the body", async () => {
      await submit(validHikeBody({ hikerId: 99, status: "RETURNED" }), 7);

      const [attributes] = create.mock.calls[0];
      expect(attributes.hikerId).toBe(7);
      expect(attributes).not.toHaveProperty("status");
    });

    it("runs the overlap check and the insert in an IMMEDIATE transaction", async () => {
      const tx = { id: "tx" };
      transaction.mockImplementation((_options, callback) => callback(tx));

      await submit(validHikeBody());

      expect(transaction).toHaveBeenCalledWith(
        { type: Transaction.TYPES.IMMEDIATE },
        expect.any(Function),
      );
      expect(findOne).toHaveBeenCalledWith(expect.objectContaining({ transaction: tx }));
      expect(create).toHaveBeenCalledWith(expect.any(Object), { transaction: tx });
    });
  });

  describe("overlapping hikes", () => {
    it("looks for ongoing hikes of the same hiker that strictly overlap the new interval", async () => {
      const departureTime = futureDate(2);
      const expectedReturnTime = futureDate(6);

      await submit(validHikeBody({ departureTime, expectedReturnTime }), 5);

      const { where } = findOne.mock.calls[0][0];
      expect(where.hikerId).toBe(5);
      expect(where.status).toBe("ONGOING");
      // Strict bounds: a hike ending exactly when the new one starts (or
      // starting exactly when it ends) is contiguous, not overlapping.
      expect(where.departureTime[Op.lt]).toEqual(new Date(expectedReturnTime));
      expect(where.expectedReturnTime[Op.gt]).toEqual(new Date(departureTime));
    });

    it("registers the hike when no overlapping hike exists", async () => {
      const created = { id: 3, destination: "Rifugio Quintino Sella" };
      create.mockResolvedValue(created);
      findByPk.mockResolvedValue(created);

      const res = await submit(validHikeBody());

      expect(create).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(created);
    });
  });

  describe("database failures", () => {
    it("returns 500 without creating the hike when the overlap check fails", async () => {
      findOne.mockRejectedValue(new Error("db down"));

      const res = await submit(validHikeBody());

      expect(create).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to register hike" });
    });

    it("returns 500 when the transaction cannot be started", async () => {
      transaction.mockRejectedValue(new Error("SQLITE_BUSY"));

      const res = await submit(validHikeBody());

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to register hike" });
    });
  });

  describe("getMyHikes", () => {
    it("returns an empty list when the hiker has registered no hikes", async () => {
      findAll.mockResolvedValue([]);
      const res = mockRes();

      await getMyHikes(mockReq({ sessionUserId: 3 }), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([]);
    });
  });
});

// MH-156: cancel a hike that has not started yet
describe("Hike Controller - cancelHike", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(["abc", "0", "-1", "1.5"])("rejects invalid hike id %s", async (id) => {
    const res = mockRes();

    await cancelHike(mockReq({ params: { id }, sessionUserId: 7 }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Invalid hike id" });
    expect(update).not.toHaveBeenCalled();
  });

  it("cancels the hiker's own hike atomically, only before departure", async () => {
    const hike = { id: 1, hikerId: 7, status: "CANCELLED" };
    update.mockResolvedValue([1]);
    findByPk.mockResolvedValue(hike);
    const res = mockRes();
    const before = Date.now();

    await cancelHike(mockReq({ params: { id: "1" }, sessionUserId: 7 }), res);

    expect(update).toHaveBeenCalledTimes(1);
    const [values, { where }] = update.mock.calls[0];
    expect(values).toEqual({ status: "CANCELLED" });
    expect(where).toMatchObject({ id: 1, hikerId: 7, status: "ONGOING" });
    const notBefore = where.departureTime[Op.gt];
    expect(notBefore).toBeInstanceOf(Date);
    expect(notBefore.getTime()).toBeGreaterThanOrEqual(before);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(hike);
  });

  it("returns 404 when the hike does not exist", async () => {
    update.mockResolvedValue([0]);
    findByPk.mockResolvedValue(null);
    const res = mockRes();

    await cancelHike(mockReq({ params: { id: "1" }, sessionUserId: 7 }), res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
  });

  it("returns 404 when the hike belongs to another hiker", async () => {
    update.mockResolvedValue([0]);
    findByPk.mockResolvedValue({ hikerId: 99, status: "ONGOING" });
    const res = mockRes();

    await cancelHike(mockReq({ params: { id: "1" }, sessionUserId: 7 }), res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it.each(["RETURNED", "CANCELLED"])("returns 409 when the hike is already %s", async (status) => {
    update.mockResolvedValue([0]);
    findByPk.mockResolvedValue({ hikerId: 7, status });
    const res = mockRes();

    await cancelHike(mockReq({ params: { id: "1" }, sessionUserId: 7 }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: "Hike is already closed" });
  });

  it("returns 409 when the hike has already started", async () => {
    update.mockResolvedValue([0]);
    findByPk.mockResolvedValue({ hikerId: 7, status: "ONGOING" });
    const res = mockRes();

    await cancelHike(mockReq({ params: { id: "1" }, sessionUserId: 7 }), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: "Hike has already started: confirm your safe arrival instead",
    });
  });

  it("returns 500 when the query fails", async () => {
    update.mockRejectedValue(new Error("db down"));
    const res = mockRes();

    await cancelHike(mockReq({ params: { id: "1" } }), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Failed to cancel hike" });
  });
});

// MH-23: optional party size and partial list of party members
describe("Hike Controller - register party members (MH-23)", () => {
  function validHikeBody(overrides = {}) {
    return {
      destination: "Rifugio Quintino Sella",
      departureTime: futureDate(2),
      expectedReturnTime: futureDate(6),
      ...overrides,
    };
  }

  async function submit(body, sessionUserId = 1) {
    const res = mockRes();
    await createHike(mockReq({ body, sessionUserId }), res);
    return res;
  }

  function expectRejected(res, error) {
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error });
    expect(transaction).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    findOne.mockResolvedValue(null);
    create.mockResolvedValue({ id: 11 });
    bulkCreate.mockResolvedValue([]);
    findByPk.mockResolvedValue({ id: 11, partyMembers: [] });
    transaction.mockImplementation((_options, callback) => callback({}));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("no party information", () => {
    it("registers the hike with no party size and no members", async () => {
      const res = await submit(validHikeBody());

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ partySize: null }),
        expect.any(Object),
      );
      expect(bulkCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("treats null partySize and null members as not provided", async () => {
      const res = await submit(validHikeBody({ partySize: null, members: null }));

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ partySize: null }),
        expect.any(Object),
      );
      expect(bulkCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });
  });

  describe("party size", () => {
    it("stores the party size alone, without any member detail", async () => {
      const res = await submit(validHikeBody({ partySize: 4 }));

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ partySize: 4 }),
        expect.any(Object),
      );
      expect(bulkCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("accepts a solo hike (party size 1)", async () => {
      const res = await submit(validHikeBody({ partySize: 1, members: [] }));

      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("accepts the maximum party size", async () => {
      const res = await submit(validHikeBody({ partySize: MAX_HIKE_PARTY_SIZE }));

      expect(res.status).toHaveBeenCalledWith(201);
    });

    it.each([0, -1, 1.5, "3", true, {}])("rejects partySize %j", async (partySize) => {
      expectRejected(
        await submit(validHikeBody({ partySize })),
        "partySize must be a positive integer",
      );
    });

    it("rejects a party size above the maximum", async () => {
      expectRejected(
        await submit(validHikeBody({ partySize: MAX_HIKE_PARTY_SIZE + 1 })),
        `partySize cannot exceed ${MAX_HIKE_PARTY_SIZE}`,
      );
    });
  });

  describe("party members", () => {
    it("stores a partial list of members linked to the new hike, trimmed", async () => {
      const res = await submit(validHikeBody({
        partySize: 4,
        members: [
          { firstName: "  Anna ", lastName: " Rossi ", phone: " +39 333 1234567 " },
          { firstName: "Marco", lastName: "Bianchi" },
        ],
      }));

      expect(bulkCreate).toHaveBeenCalledWith(
        [
          { hikeId: 11, firstName: "Anna", lastName: "Rossi", phone: "+39 333 1234567" },
          { hikeId: 11, firstName: "Marco", lastName: "Bianchi", phone: null },
        ],
        expect.objectContaining({ transaction: expect.any(Object) }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("accepts as many members as the party size minus the registering hiker", async () => {
      const res = await submit(validHikeBody({
        partySize: 3,
        members: [{ firstName: "Anna", lastName: "Rossi" }, { firstName: "Marco", lastName: "Bianchi" }],
      }));

      expect(bulkCreate).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("normalizes a blank phone to null", async () => {
      await submit(validHikeBody({
        partySize: 2,
        members: [{ firstName: "Anna", lastName: "Rossi", phone: "   " }],
      }));

      expect(bulkCreate).toHaveBeenCalledWith(
        [{ hikeId: 11, firstName: "Anna", lastName: "Rossi", phone: null }],
        expect.any(Object),
      );
    });

    it("saves hike and members in the same transaction", async () => {
      const tx = { id: "tx" };
      transaction.mockImplementation((_options, callback) => callback(tx));

      await submit(validHikeBody({ partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] }));

      expect(create).toHaveBeenCalledWith(expect.any(Object), { transaction: tx });
      expect(bulkCreate).toHaveBeenCalledWith(expect.any(Array), { transaction: tx });
      expect(findByPk).toHaveBeenCalledWith(11, expect.objectContaining({ transaction: tx }));
    });

    it("responds with the hike reloaded together with its party", async () => {
      const reloaded = { id: 11, partySize: 2, partyMembers: [{ id: 1, firstName: "Anna", lastName: "Rossi" }] };
      findByPk.mockResolvedValue(reloaded);

      const res = await submit(validHikeBody({ partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] }));

      expect(findByPk).toHaveBeenCalledWith(11, expect.objectContaining({
        include: [expect.objectContaining({ model: mockHikePartyMemberModel, as: "partyMembers" })],
      }));
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(reloaded);
    });

    it("rejects members without a party size", async () => {
      expectRejected(
        await submit(validHikeBody({ members: [{ firstName: "Anna", lastName: "Rossi" }] })),
        "partySize is required when party members are provided",
      );
    });

    it("rejects more members than the party size allows", async () => {
      expectRejected(
        await submit(validHikeBody({ partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }, { firstName: "Marco", lastName: "Bianchi" }] })),
        "Too many party members for the declared party size (the party size includes you)",
      );
    });

    it("rejects any member for a solo hike", async () => {
      expectRejected(
        await submit(validHikeBody({ partySize: 1, members: [{ firstName: "Anna", lastName: "Rossi" }] })),
        "Too many party members for the declared party size (the party size includes you)",
      );
    });

    it.each([["a string", "Anna"], ["an object", { firstName: "Anna", lastName: "Rossi" }]])(
      "rejects members given as %s",
      async (_label, members) => {
        expectRejected(await submit(validHikeBody({ partySize: 3, members })), "members must be an array");
      },
    );

    it.each([["null", null], ["a string", "Anna"], ["an array", ["Anna"]]])(
      "rejects a member given as %s",
      async (_label, member) => {
        expectRejected(
          await submit(validHikeBody({ partySize: 3, members: [member] })),
          "Each party member must be an object",
        );
      },
    );

    it.each([undefined, "", "   ", 42])("rejects a member with first name %j", async (firstName) => {
      expectRejected(
        await submit(validHikeBody({ partySize: 3, members: [{ firstName, lastName: "Rossi" }] })),
        "Each party member must have a first name",
      );
    });

    it.each([undefined, "", "   ", 42])("rejects a member with last name %j", async (lastName) => {
      expectRejected(
        await submit(validHikeBody({ partySize: 3, members: [{ firstName: "Anna", lastName }] })),
        "Each party member must have a last name",
      );
    });

    it("rejects a non-string phone", async () => {
      expectRejected(
        await submit(validHikeBody({
          partySize: 3,
          members: [{ firstName: "Anna", lastName: "Rossi", phone: 3331234567 }],
        })),
        "Invalid party member phone",
      );
    });
  });

  it("does not save members when the hike overlaps another one", async () => {
    findOne.mockResolvedValue({ id: 8 });

    const res = await submit(validHikeBody({ partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] }));

    expect(bulkCreate).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it("returns 500 when saving the members fails", async () => {
    bulkCreate.mockRejectedValue(new Error("db down"));

    const res = await submit(validHikeBody({ partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] }));

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Failed to register hike" });
  });
});

// MH-23: party information can be provided and updated until the hike starts
describe("Hike Controller - updateHikeParty (MH-23)", () => {
  let hikeInstance;
  let tx;

  async function submit({ id = "11", body, sessionUserId = 7 } = {}) {
    const res = mockRes();
    await updateHikeParty(mockReq({ params: { id }, body, sessionUserId }), res);
    return res;
  }

  function expectNothingWritten() {
    expect(hikeInstance.update).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    tx = { id: "tx" };
    hikeInstance = { id: 11, hikerId: 7, status: "ONGOING", update: vi.fn().mockResolvedValue(undefined) };
    findOne.mockResolvedValue(hikeInstance);
    destroy.mockResolvedValue(0);
    bulkCreate.mockResolvedValue([]);
    findByPk.mockResolvedValue({ id: 11, partySize: 3, partyMembers: [] });
    transaction.mockImplementation((_options, callback) => callback(tx));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("request validation", () => {
    it.each(["abc", "0", "-1", "1.5"])("rejects invalid hike id %s", async (id) => {
      const res = await submit({ id, body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid hike id" });
      expect(transaction).not.toHaveBeenCalled();
    });

    it.each([["undefined", undefined], ["null", null], ["an array", []]])(
      "rejects a body that is %s",
      async (_label, body) => {
        const res = await submit({ body });

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: "Invalid request body" });
        expect(transaction).not.toHaveBeenCalled();
      },
    );

    it.each([
      [{ partySize: 0 }, "partySize must be a positive integer"],
      [{ members: [{ firstName: "Anna", lastName: "Rossi" }] }, "partySize is required when party members are provided"],
      [{ partySize: 2, members: [{ firstName: "Anna" }] }, "Each party member must have a last name"],
      [
        { partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }, { firstName: "Marco", lastName: "Bianchi" }] },
        "Too many party members for the declared party size (the party size includes you)",
      ],
    ])("rejects invalid party data %j without touching the database", async (body, error) => {
      const res = await submit({ body });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error });
      expect(transaction).not.toHaveBeenCalled();
      expectNothingWritten();
    });
  });

  describe("successful update", () => {
    it("replaces party size and members of the hiker's own hike in one transaction", async () => {
      const reloaded = {
        id: 11,
        partySize: 3,
        partyMembers: [{ id: 5, firstName: "Anna", lastName: "Rossi", phone: null }],
      };
      findByPk.mockResolvedValue(reloaded);

      const res = await submit({
        body: { partySize: 3, members: [{ firstName: " Anna ", lastName: "Rossi" }] },
      });

      expect(transaction).toHaveBeenCalledWith({ type: Transaction.TYPES.IMMEDIATE }, expect.any(Function));
      expect(hikeInstance.update).toHaveBeenCalledWith({ partySize: 3 }, { transaction: tx });
      expect(destroy).toHaveBeenCalledWith({ where: { hikeId: 11 }, transaction: tx });
      expect(bulkCreate).toHaveBeenCalledWith(
        [{ hikeId: 11, firstName: "Anna", lastName: "Rossi", phone: null }],
        { transaction: tx },
      );
      expect(findByPk).toHaveBeenCalledWith(11, expect.objectContaining({
        include: [expect.objectContaining({ model: mockHikePartyMemberModel, as: "partyMembers" })],
        transaction: tx,
      }));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(reloaded);
    });

    it("removes old members before saving the new list", async () => {
      await submit({ body: { partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] } });

      expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(bulkCreate.mock.invocationCallOrder[0]);
    });

    it("only looks for the hiker's own ongoing hike that has not started yet", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2030-07-14T08:00:00.000Z"));

      try {
        await submit({ body: { partySize: 2 }, sessionUserId: 7 });
      } finally {
        vi.useRealTimers();
      }

      const { where, transaction: usedTx } = findOne.mock.calls[0][0];
      expect(usedTx).toBe(tx);
      expect(where).toMatchObject({ id: 11, hikerId: 7, status: "ONGOING" });
      expect(where.departureTime[Op.gt]).toEqual(new Date("2030-07-14T08:00:00.000Z"));
    });

    it("can clear the party information entirely", async () => {
      const res = await submit({ body: { partySize: null, members: [] } });

      expect(hikeInstance.update).toHaveBeenCalledWith({ partySize: null }, { transaction: tx });
      expect(destroy).toHaveBeenCalledWith({ where: { hikeId: 11 }, transaction: tx });
      expect(bulkCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("accepts an update of the party size only", async () => {
      const res = await submit({ body: { partySize: 5 } });

      expect(hikeInstance.update).toHaveBeenCalledWith({ partySize: 5 }, { transaction: tx });
      expect(bulkCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("hike that cannot be updated", () => {
    beforeEach(() => {
      findOne.mockResolvedValue(null);
    });

    it("returns 404 when the hike does not exist", async () => {
      findByPk.mockResolvedValue(null);

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
      expectNothingWritten();
    });

    it("returns 404 when the hike belongs to another hiker", async () => {
      findByPk.mockResolvedValue({ id: 11, hikerId: 99, status: "ONGOING" });

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
    });

    it.each(["RETURNED", "CANCELLED"])("returns 409 when the hike is %s", async (status) => {
      findByPk.mockResolvedValue({ id: 11, hikerId: 7, status });

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike is already closed" });
    });

    it("returns 409 when the hike has already started", async () => {
      findByPk.mockResolvedValue({ id: 11, hikerId: 7, status: "ONGOING" });

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        error: "Hike has already started: party details can no longer be changed",
      });
      expectNothingWritten();
    });
  });

  describe("database failures", () => {
    it("returns 400 when the model rejects the data", async () => {
      const validationError = new Error("validation failed");
      validationError.name = "SequelizeValidationError";
      hikeInstance.update.mockRejectedValue(validationError);

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: "Invalid party data" });
    });

    it("returns 500 when saving the members fails", async () => {
      bulkCreate.mockRejectedValue(new Error("db down"));

      const res = await submit({ body: { partySize: 2, members: [{ firstName: "Anna", lastName: "Rossi" }] } });

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to update party" });
    });

    it("returns 500 when the transaction cannot be started", async () => {
      transaction.mockRejectedValue(new Error("SQLITE_BUSY"));

      const res = await submit({ body: { partySize: 2 } });

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to update party" });
    });
  });
});
