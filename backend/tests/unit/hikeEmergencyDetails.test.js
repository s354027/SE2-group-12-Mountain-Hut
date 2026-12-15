// MH-171: unit tests for MH-25 "Access emergency details".
// The warden retrieves an (overdue) hike's route, party and emergency
// information so that it can be passed on to rescue services.
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { createHikeController, computeOverdueMinutes } from "../../src/controllers/hikeController.js";

const { findByPk } = vi.hoisted(() => ({
  findByPk: vi.fn(),
}));

const mockRes = () => {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.set = vi.fn().mockReturnValue(res);
  return res;
};

const mockReq = (id) => ({
  params: { id },
  session: { user: { id: 99, role: "WARDEN" } },
});

const mockUserModel = { name: "User" };
const mockHikePartyMemberModel = { name: "HikePartyMember" };
const mockHikeAlertModel = { name: "HikeAlert" };

const { getHikeEmergencyDetails } = createHikeController({
  Hike: { findByPk },
  User: mockUserModel,
  HikePartyMember: mockHikePartyMemberModel,
  HikeAlert: mockHikeAlertModel,
  sequelize: { transaction: vi.fn() },
});

const NOW = new Date("2026-07-15T18:00:00.000Z");
const MINUTE = 60 * 1000;

function minutesFromNow(minutes) {
  return new Date(NOW.getTime() + minutes * MINUTE);
}

function buildHike(overrides = {}) {
  return {
    id: 42,
    status: "ONGOING",
    destination: "Punta Gastaldi",
    route: "via the Chiaretto lake",
    waypoints: "Viso Mozzo",
    departureTime: minutesFromNow(-8 * 60),
    expectedReturnTime: minutesFromNow(-135),
    partySize: 3,
    hiker: {
      id: 7,
      firstName: "Mario",
      lastName: "Rossi",
      email: "mario.rossi@example.com",
      phone: "+39 333 1234567",
      notes: "registered mountain guide",
      emergencyContact: "Lucia Rossi +39 333 7654321",
    },
    partyMembers: [
      { id: 1, firstName: "Anna", lastName: "Bianchi", phone: "+39 340 1111111" },
      { id: 2, firstName: "Luca", lastName: "Verdi", phone: null },
    ],
    alerts: [
      { id: 10, level: 2, createdAt: minutesFromNow(-15) },
    ],
    ...overrides,
  };
}

describe("computeOverdueMinutes (MH-25)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 0 for an ongoing hike whose expected return is in the future", () => {
    const hike = { status: "ONGOING", expectedReturnTime: minutesFromNow(30) };
    expect(computeOverdueMinutes(hike, NOW)).toBe(0);
  });

  it("returns 0 exactly at the expected return time", () => {
    const hike = { status: "ONGOING", expectedReturnTime: NOW };
    expect(computeOverdueMinutes(hike, NOW)).toBe(0);
  });

  it("rounds down a delay shorter than one minute to 0", () => {
    const hike = { status: "ONGOING", expectedReturnTime: new Date(NOW.getTime() - 30 * 1000) };
    expect(computeOverdueMinutes(hike, NOW)).toBe(0);
  });

  it("returns the whole minutes elapsed since the expected return time", () => {
    const hike = { status: "ONGOING", expectedReturnTime: minutesFromNow(-135) };
    expect(computeOverdueMinutes(hike, NOW)).toBe(135);
  });

  it("rounds down partial minutes", () => {
    const hike = {
      status: "ONGOING",
      expectedReturnTime: new Date(NOW.getTime() - (10 * MINUTE + 59 * 1000)),
    };
    expect(computeOverdueMinutes(hike, NOW)).toBe(10);
  });

  it("accepts the expected return time as an ISO string or a Date", () => {
    const expected = minutesFromNow(-90);
    const fromDate = computeOverdueMinutes({ status: "ONGOING", expectedReturnTime: expected }, NOW);
    const fromString = computeOverdueMinutes(
      { status: "ONGOING", expectedReturnTime: expected.toISOString() },
      NOW,
    );

    expect(fromDate).toBe(90);
    expect(fromString).toBe(90);
  });

  it.each(["RETURNED", "CANCELLED"])("never considers a %s hike overdue", (status) => {
    const hike = { status, expectedReturnTime: minutesFromNow(-6 * 60) };
    expect(computeOverdueMinutes(hike, NOW)).toBe(0);
  });

  it("uses the current time when no reference time is given", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    const hike = { status: "ONGOING", expectedReturnTime: minutesFromNow(-180) };
    expect(computeOverdueMinutes(hike)).toBe(180);
  });
});

describe("Hike Controller - getHikeEmergencyDetails (MH-25)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("request validation", () => {
    it.each(["abc", "0", "-3", "1.5", "9007199254740993", ""])(
      "rejects the invalid hike id %j with 400",
      async (id) => {
        const res = mockRes();

        await getHikeEmergencyDetails(mockReq(id), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: "Invalid hike id" });
        expect(findByPk).not.toHaveBeenCalled();
        expect(res.set).not.toHaveBeenCalled();
      },
    );
  });

  describe("query", () => {
    it("looks the hike up by its numeric id", async () => {
      findByPk.mockResolvedValue(buildHike());

      await getHikeEmergencyDetails(mockReq("42"), mockRes());

      expect(findByPk).toHaveBeenCalledTimes(1);
      expect(findByPk.mock.calls[0][0]).toBe(42);
    });

    it("includes the hiker's contacts, the party members and the alert history", async () => {
      findByPk.mockResolvedValue(buildHike());

      await getHikeEmergencyDetails(mockReq("42"), mockRes());

      const options = findByPk.mock.calls[0][1];
      expect(options.include).toEqual([
        {
          model: mockUserModel,
          as: "hiker",
          attributes: ["id", "firstName", "lastName", "email", "phone", "notes", "emergencyContact"],
        },
        {
          model: mockHikePartyMemberModel,
          as: "partyMembers",
          attributes: ["id", "firstName", "lastName", "phone"],
        },
        {
          model: mockHikeAlertModel,
          as: "alerts",
          attributes: ["id", "level", "createdAt"],
          required: false,
        },
      ]);
    });

    it("orders party members by id and alerts by level", async () => {
      findByPk.mockResolvedValue(buildHike());

      await getHikeEmergencyDetails(mockReq("42"), mockRes());

      const options = findByPk.mock.calls[0][1];
      expect(options.order).toEqual([
        [{ model: mockHikePartyMemberModel, as: "partyMembers" }, "id", "ASC"],
        [{ model: mockHikeAlertModel, as: "alerts" }, "level", "ASC"],
      ]);
    });
  });

  describe("hike not found", () => {
    it("returns 404 when the hike does not exist", async () => {
      findByPk.mockResolvedValue(null);
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("404"), res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: "Hike not found" });
      expect(res.set).not.toHaveBeenCalled();
    });
  });

  describe("overdue hike", () => {
    it("returns route, timing, hiker, party and alert details for rescue services", async () => {
      const hike = buildHike();
      findByPk.mockResolvedValue(hike);
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        hikeId: 42,
        status: "ONGOING",
        destination: "Punta Gastaldi",
        route: "via the Chiaretto lake",
        waypoints: "Viso Mozzo",
        departureTime: hike.departureTime,
        expectedReturnTime: hike.expectedReturnTime,
        isOverdue: true,
        overdueMinutes: 135,
        generatedAt: NOW,
        hiker: {
          id: 7,
          firstName: "Mario",
          lastName: "Rossi",
          email: "mario.rossi@example.com",
          phone: "+39 333 1234567",
          notes: "registered mountain guide",
          emergencyContact: "Lucia Rossi +39 333 7654321",
        },
        party: {
          partySize: 3,
          members: [
            { id: 1, firstName: "Anna", lastName: "Bianchi", phone: "+39 340 1111111" },
            { id: 2, firstName: "Luca", lastName: "Verdi", phone: null },
          ],
        },
        alerts: [{ id: 10, level: 2, createdAt: minutesFromNow(-15) }],
      });
    });

    it("disables caching of the sensitive emergency details", async () => {
      findByPk.mockResolvedValue(buildHike());
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      expect(res.set).toHaveBeenCalledWith("Cache-Control", "no-store");
    });

    it("keeps the order of party members and alerts as returned by the database", async () => {
      findByPk.mockResolvedValue(
        buildHike({
          partyMembers: [
            { id: 3, firstName: "C", lastName: "C", phone: null },
            { id: 5, firstName: "E", lastName: "E", phone: null },
          ],
          alerts: [
            { id: 20, level: 2, createdAt: minutesFromNow(-240) },
            { id: 21, level: 3, createdAt: minutesFromNow(-180) },
            { id: 22, level: 4, createdAt: minutesFromNow(-120) },
          ],
        }),
      );
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(body.party.members.map((member) => member.id)).toEqual([3, 5]);
      expect(body.alerts.map((alert) => alert.level)).toEqual([2, 3, 4]);
    });
  });

  describe("response projection", () => {
    it("does not leak fields other than the ones needed by rescue services", async () => {
      findByPk.mockResolvedValue(
        buildHike({
          hikerId: 7,
          createdAt: minutesFromNow(-600),
          hiker: {
            id: 7,
            firstName: "Mario",
            lastName: "Rossi",
            email: "mario.rossi@example.com",
            phone: "+39 333 1234567",
            notes: null,
            emergencyContact: null,
            passwordHash: "$2b$10$secret",
            role: "HIKER",
            mustChangePassword: false,
          },
          partyMembers: [
            { id: 1, firstName: "Anna", lastName: "Bianchi", phone: null, hikeId: 42, createdAt: NOW },
          ],
          alerts: [
            { id: 10, level: 2, createdAt: NOW, hikeId: 42, emailSentAt: NOW, popupSeenAt: null },
          ],
        }),
      );
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(Object.keys(body).sort()).toEqual(
        [
          "alerts",
          "departureTime",
          "destination",
          "expectedReturnTime",
          "generatedAt",
          "hikeId",
          "hiker",
          "isOverdue",
          "overdueMinutes",
          "party",
          "route",
          "status",
          "waypoints",
        ].sort(),
      );
      expect(Object.keys(body.hiker).sort()).toEqual(
        ["email", "emergencyContact", "firstName", "id", "lastName", "notes", "phone"].sort(),
      );
      expect(body.hiker).not.toHaveProperty("passwordHash");
      expect(body.hiker).not.toHaveProperty("role");
      expect(body.party.members[0]).toEqual({ id: 1, firstName: "Anna", lastName: "Bianchi", phone: null });
      expect(body.alerts[0]).toEqual({ id: 10, level: 2, createdAt: NOW });
    });
  });

  describe("edge cases", () => {
    it("reports a hike that is not overdue yet", async () => {
      findByPk.mockResolvedValue(buildHike({ expectedReturnTime: minutesFromNow(60), alerts: [] }));
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(res.status).toHaveBeenCalledWith(200);
      expect(body.isOverdue).toBe(false);
      expect(body.overdueMinutes).toBe(0);
      expect(body.alerts).toEqual([]);
    });

    it("never reports a returned hike as overdue, even after its expected return", async () => {
      findByPk.mockResolvedValue(buildHike({ status: "RETURNED", expectedReturnTime: minutesFromNow(-300) }));
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(body.status).toBe("RETURNED");
      expect(body.isOverdue).toBe(false);
      expect(body.overdueMinutes).toBe(0);
    });

    it("returns null optional hiker information as it is", async () => {
      findByPk.mockResolvedValue(
        buildHike({
          hiker: {
            id: 8,
            firstName: "Giulia",
            lastName: "Neri",
            email: "giulia@example.com",
            phone: null,
            notes: null,
            emergencyContact: null,
          },
        }),
      );
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(body.hiker).toEqual({
        id: 8,
        firstName: "Giulia",
        lastName: "Neri",
        email: "giulia@example.com",
        phone: null,
        notes: null,
        emergencyContact: null,
      });
    });

    it("returns a null hiker when the hiker record is missing", async () => {
      findByPk.mockResolvedValue(buildHike({ hiker: null }));
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].hiker).toBeNull();
    });

    it("returns empty lists when there is no party information nor alert", async () => {
      findByPk.mockResolvedValue(
        buildHike({ partySize: null, partyMembers: undefined, alerts: undefined }),
      );
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(body.party).toEqual({ partySize: null, members: [] });
      expect(body.alerts).toEqual([]);
    });

    it("returns partial party details unchanged (MH-23)", async () => {
      findByPk.mockResolvedValue(
        buildHike({
          partySize: 4,
          partyMembers: [{ id: 1, firstName: "Anna", lastName: "Bianchi", phone: null }],
        }),
      );
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      expect(res.json.mock.calls[0][0].party).toEqual({
        partySize: 4,
        members: [{ id: 1, firstName: "Anna", lastName: "Bianchi", phone: null }],
      });
    });

    it("returns optional route and waypoints as null when not provided", async () => {
      findByPk.mockResolvedValue(buildHike({ route: null, waypoints: null }));
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      const body = res.json.mock.calls[0][0];
      expect(body.route).toBeNull();
      expect(body.waypoints).toBeNull();
      expect(body.destination).toBe("Punta Gastaldi");
    });
  });

  describe("database failures", () => {
    it("returns 500 when the query fails", async () => {
      findByPk.mockRejectedValue(new Error("db down"));
      const res = mockRes();

      await getHikeEmergencyDetails(mockReq("42"), res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: "Failed to retrieve emergency details" });
      expect(console.error).toHaveBeenCalled();
      expect(res.set).not.toHaveBeenCalled();
    });
  });
});
