import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { Op } from "sequelize";
import { createSlotController } from "../../src/controllers/slotController.js";

const NOT_ARCHIVED = { [Op.ne]: "ARCHIVED" };

const { findAll, findByPk, create, findAllTables, bookingCount } = vi.hoisted(
  () => ({
    findAll: vi.fn(),
    findByPk: vi.fn(),
    create: vi.fn(),
    findAllTables: vi.fn(),
    bookingCount: vi.fn(),
  }),
);

const mockRes = () => {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  return res;
};

const mockReq = ({ body = undefined, query = {}, params = {} } = {}) => ({
  body,
  query,
  params,
});

const {
  createSlot,
  getSlots,
  getSlotById,
  updateSlot,
  deleteSlot,
  copyTablesFromSlot,
} = createSlotController({
  Slot: { findAll, findByPk, create },
  DiningTable: { findAll: findAllTables },
  Booking: { count: bookingCount },
});

describe("Slot Controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    findAll.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should return all slots when getSlots is called", async () => {
    const mockSlots = [{ id: 1 }, { id: 2 }];
    findAll.mockResolvedValue(mockSlots);
    const req = mockReq();
    const res = mockRes();

    await getSlots(req, res);

    expect(findAll).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mockSlots);
  });

  it("should include the active booking count and hide archived slots in getSlots (MH-96)", async () => {
    await getSlots(mockReq(), mockRes());

    const [[options]] = findAll.mock.calls;
    expect(options.where).toEqual({ status: NOT_ARCHIVED });
    expect(options.attributes.include).toEqual([
      [expect.anything(), "activeBookingCount"],
    ]);
  });

  it("should return 500 when an error occurs in getSlots", async () => {
    findAll.mockRejectedValue(new Error("Database error"));
    const req = mockReq();
    const res = mockRes();

    await getSlots(req, res);

    expect(findAll).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: "Failed to retrieve slots",
    });
  });

  it("should use meal and date filters when provided in getSlots", async () => {
    const mockSlots = [{ id: 1 }];
    findAll.mockResolvedValue(mockSlots);
    const req = mockReq({ query: { meal: "LUNCH", date: "2024-06-01" } });
    const res = mockRes();

    await getSlots(req, res);

    expect(findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            meal: "LUNCH",
            date: "2024-06-01",
          }),
        }),
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mockSlots);
  });

  it("should return 404 when slot is not found in getSlotById", async () => {
    findByPk.mockResolvedValue(null);
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await getSlotById(req, res);

    expect(findByPk).toHaveBeenCalledWith("42", expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot not found" });
  });

  it("should return 500 when an error occurs in getSlotById", async () => {
    findByPk.mockRejectedValue(new Error("Database error"));
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await getSlotById(req, res);

    expect(findByPk).toHaveBeenCalledWith("42", expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Failed to retrieve slot" });
  });

  it("should return the slot when found in getSlotById", async () => {
    const mockSlot = { id: 42 };
    findByPk.mockResolvedValue(mockSlot);
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await getSlotById(req, res);

    expect(findByPk).toHaveBeenCalledWith("42", expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mockSlot);
  });

  it("should return 400 when no date is provided in createSlot", async () => {
    const req = mockReq({ body: {} });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "date, startTime, duration, and meal are required fields",
    });
  });

  it("should return 400 when the request body is missing in createSlot", async () => {
    const req = mockReq();
    const res = mockRes();

    await createSlot(req, res);

    expect(findAll).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "date, startTime, duration, and meal are required fields",
    });
  });

  it("should return 400 when no startTime is provided in createSlot", async () => {
    const req = mockReq({ body: { date: "2024-06-01" } });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "date, startTime, duration, and meal are required fields",
    });
  });

  it("should return 400 when no duration is provided in createSlot", async () => {
    const req = mockReq({ body: { date: "2024-06-01", startTime: "12:00" } });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "date, startTime, duration, and meal are required fields",
    });
  });

  it("should return 400 when no meal is provided in createSlot", async () => {
    const req = mockReq({
      body: { date: "2024-06-01", startTime: "12:00", duration: 60 },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "date, startTime, duration, and meal are required fields",
    });
  });

  it("returns 400 if meal is not LUNCH or DINNER in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "BREAKFAST",
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "meal must be LUNCH or DINNER",
    });
  });

  it("should return 400 when duration is not a number in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: "sixty",
        meal: "LUNCH",
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "duration must be a positive integer (minutes)",
    });
  });

  it("should return 400 when duration is not a positive integer in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: -30,
        meal: "LUNCH",
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "duration must be a positive integer (minutes)",
    });
  });

  it("should return 400 when table capacity is not a positive integer in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: -4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error:
        "totalCapacity must be specified or calculated from assigned tables",
    });
  });

  it("should return 400 when table length is different from the tables in the database", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
        status: null,
        tableIds: [1, 2, 3, 4],
      },
    });
    const res = mockRes();

    findAllTables.mockResolvedValue([{ id: 1 }, { id: 2 }]); // Simulate fewer tables in the database

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "One or more tableIds are invalid",
    });
  });

  it("should return 400 when totalCapacity is negative in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: -4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error:
        "totalCapacity must be specified or calculated from assigned tables",
    });
  });

  it("should assume totalCapacity from tableIds if not provided in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        tableIds: [1, 2],
      },
    });
    const res = mockRes();

    findAllTables.mockResolvedValue([
      { id: 1, seats: 2 },
      { id: 2, seats: 4 },
    ]); // Simulate tables in the database
    create.mockResolvedValue({ id: 10, setTables: vi.fn() });
    findByPk.mockResolvedValue({ id: 10, totalCapacity: 6 });

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ totalCapacity: 6 }),
    );
  });

  it("should create a slot successfully when all required fields are provided", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    create.mockResolvedValue({ id: 10, setTables: vi.fn() });
    findByPk.mockResolvedValue({ id: 10 });

    await createSlot(req, res);
    expect(create).toHaveBeenCalledWith({
      date: "2024-06-01",
      startTime: "12:00",
      duration: 60,
      meal: "LUNCH",
      totalCapacity: 4,
      status: "OPEN",
    });
  });

  it("should return 400 if source slot is not found when copying a slot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        sourceSlotId: 999, // Non-existent slot ID
      },
    });
    const res = mockRes();

    findByPk.mockResolvedValue(null); // Simulate source slot not found

    await createSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith(999, expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "Source slot not found",
    });
  });

  it("should return 400 if source slot has no tables assigned when copying a slot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        sourceSlotId: 1,
      },
    });
    const res = mockRes();

    findByPk.mockResolvedValue({
      id: 1,
      getTables: vi.fn().mockResolvedValue([]), // Simulate no tables assigned
    });

    await createSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith(1, expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "Selected source slot has no tables assigned",
    });
  });

  it("should use source slot tables and totalCapacity when copying a slot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        sourceSlotId: 1,
      },
    });
    const res = mockRes();

    const mockSourceSlot = {
      id: 1,
      tables: [
        { id: 1, seats: 2 },
        { id: 2, seats: 4 },
      ],
    };
    const newSlot = { id: 10, setTables: vi.fn() };

    findByPk
      .mockResolvedValueOnce(mockSourceSlot)
      .mockResolvedValueOnce({ id: 10 });
    create.mockResolvedValue(newSlot);

    await createSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith(1, expect.any(Object));
    expect(create).toHaveBeenCalledWith({
      date: "2024-06-01",
      startTime: "12:00",
      duration: 60,
      meal: "LUNCH",
      totalCapacity: 6, // 2 + 4 from source slot tables
      status: "OPEN",
    });

    expect(newSlot.setTables).toHaveBeenCalledWith([
      { id: 1, seats: 2 },
      { id: 2, seats: 4 },
    ]);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("should return 500 when an error occurs in createSlot", async () => {
    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    create.mockRejectedValue(new Error("Database error"));
    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Failed to create slot" });
  });

  it("should return 404 when updating a slot that does not exist", async () => {
    findByPk.mockResolvedValue(null);
    const req = mockReq({
      params: { id: "42" },
      body: { status: "CLOSED" },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot not found" });
  });

  it("should handle a missing request body in updateSlot", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "12:00",
      duration: 60,
      update: vi.fn(),
    };
    const updatedSlot = { id: 42 };
    findByPk.mockResolvedValueOnce(slot).mockResolvedValueOnce(updatedSlot);
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.update).toHaveBeenCalledWith({});
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should reject an invalid duration when updating a slot", async () => {
    const slot = { update: vi.fn() };
    findByPk.mockResolvedValue(slot);
    const req = mockReq({
      params: { id: "42" },
      body: { duration: "invalid" },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "duration must be a positive integer",
    });
    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should reject an invalid meal when updating a slot", async () => {
    const slot = { update: vi.fn() };
    findByPk.mockResolvedValue(slot);
    const req = mockReq({
      params: { id: "42" },
      body: { meal: "BREAKFAST" },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "meal must be LUNCH or DINNER",
    });
    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should update slot fields and return the updated slot", async () => {
    const slot = { id: 42, update: vi.fn() };
    const updatedSlot = { id: 42, status: "CLOSED" };
    findByPk.mockResolvedValueOnce(slot).mockResolvedValueOnce(updatedSlot);
    const req = mockReq({
      params: { id: "42" },
      body: {
        date: "2024-06-02",
        startTime: "13:00",
        duration: "90",
        meal: "dinner",
        status: "CLOSED",
        totalCapacity: 8,
      },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.update).toHaveBeenCalledWith({
      date: "2024-06-02",
      startTime: "13:00",
      duration: 90,
      meal: "DINNER",
      status: "CLOSED",
      totalCapacity: 8,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should update tables and calculate capacity when tableIds are provided", async () => {
    const slot = { id: 42, update: vi.fn(), setTables: vi.fn() };
    const tables = [
      { id: 1, seats: 2 },
      { id: 2, seats: 4 },
    ];
    const updatedSlot = { id: 42, totalCapacity: 6 };
    findByPk.mockResolvedValueOnce(slot).mockResolvedValueOnce(updatedSlot);
    findAllTables.mockResolvedValue(tables);
    const req = mockReq({
      params: { id: "42" },
      body: { tableIds: [1, 2] },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.setTables).toHaveBeenCalledWith(tables);
    expect(slot.update).toHaveBeenCalledWith({ totalCapacity: 6 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should use explicit totalCapacity when updating tables", async () => {
    const slot = { id: 42, update: vi.fn(), setTables: vi.fn() };
    const tables = [
      { id: 1, seats: 2 },
      { id: 2, seats: 4 },
    ];
    const updatedSlot = { id: 42, totalCapacity: 10 };
    findByPk.mockResolvedValueOnce(slot).mockResolvedValueOnce(updatedSlot);
    findAllTables.mockResolvedValue(tables);
    const req = mockReq({
      params: { id: "42" },
      body: { tableIds: [1, 2], totalCapacity: "10" },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.setTables).toHaveBeenCalledWith(tables);
    expect(slot.update).toHaveBeenCalledWith({ totalCapacity: 10 });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should return 400 when an update contains invalid tableIds", async () => {
    const slot = { id: 42, update: vi.fn(), setTables: vi.fn() };
    findByPk.mockResolvedValue(slot);
    findAllTables.mockResolvedValue([{ id: 1, seats: 2 }]);
    const req = mockReq({
      params: { id: "42" },
      body: { tableIds: [1, 2] },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(findAllTables).toHaveBeenCalledWith({
      where: { id: expect.any(Object) },
    });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "One or more tableIds are invalid",
    });
    expect(slot.setTables).not.toHaveBeenCalled();
    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should return 404 when slot is not found in updateSlot", async () => {
    findByPk.mockResolvedValue(null);
    const req = mockReq({ params: { id: "42" }, body: { meal: "DINNER" } });
    const res = mockRes();

    await updateSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot not found" });
  });

  it("shoudl return 400 if duration is not a positive integer in updateSlot", async () => {
    const req = mockReq({
      params: { id: "42" },
      body: { duration: -30 },
    });
    const res = mockRes();

    findByPk.mockResolvedValue({ id: 42, update: vi.fn() });

    await updateSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "duration must be a positive integer",
    });
  });

  it("should return 404 if not slot is found in deleteSlot", async () => {
    findByPk.mockResolvedValue(null);
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await deleteSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Slot not found" });
  });

  it("should delete a slot successfully", async () => {
    const slot = { id: 42, destroy: vi.fn() };
    findByPk.mockResolvedValue(slot);
    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    bookingCount.mockResolvedValue(0); // Simulate no bookings for the slot

    await deleteSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(slot.destroy).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.send).toHaveBeenCalledTimes(1);
  });

  it("should return 400 if slot has bookings and cannot be deleted", async () => {
    const slot = { id: 42, destroy: vi.fn() };
    findByPk.mockResolvedValue(slot);
    bookingCount.mockResolvedValue(5);

    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await deleteSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(bookingCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          slotId: "42",
          status: expect.any(Object),
        }),
      }),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "Cannot delete slot with active bookings",
    });
    expect(slot.destroy).not.toHaveBeenCalled();
  });

  it("should return 500 when an error occurs in deleteSlot", async () => {
    const slot = { id: 42, destroy: vi.fn() };
    findByPk.mockResolvedValue(slot);
    bookingCount.mockRejectedValue(new Error("Database error"));

    const req = mockReq({ params: { id: "42" } });
    const res = mockRes();

    await deleteSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(slot.destroy).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: "Failed to delete slot",
    });
  });

  it("should return 500 when an error occurs in updateSlot", async () => {
    const slot = { id: 42, update: vi.fn() };
    findByPk.mockResolvedValue(slot);
    slot.update.mockRejectedValue(new Error("Database error"));

    const req = mockReq({ params: { id: "42" }, body: { status: "CLOSED" } });
    const res = mockRes();

    await updateSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith("42");
    expect(slot.update).toHaveBeenCalledWith({ status: "CLOSED" });
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: "Failed to update slot",
    });
  });

  it("should return 400 when slot id is not provided in copyTablesFromSlot", async () => {
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: null } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "sourceSlotId is required",
    });
  });

  it("should return 400 when the request body is missing in copyTablesFromSlot", async () => {
    const req = mockReq({ params: { id: 41 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(findByPk).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "sourceSlotId is required",
    });
  });

  it("should return 404 when the target slot is not found", async () => {
    findByPk.mockResolvedValue(null);
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: 12 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(findByPk).toHaveBeenCalledWith(41);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      error: "Target slot not found",
    });
  });

  it("should return 404 when the source slot is not found", async () => {
    const targetSlot = { id: 41, setTables: vi.fn(), update: vi.fn() };
    findByPk.mockResolvedValueOnce(targetSlot).mockResolvedValueOnce(null);
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: 12 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(findByPk).toHaveBeenNthCalledWith(1, 41);
    expect(findByPk).toHaveBeenNthCalledWith(2, 12, expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      error: "Source slot not found",
    });
  });

  it("should return 400 when the source slot has no assigned tables", async () => {
    const targetSlot = { id: 41, setTables: vi.fn(), update: vi.fn() };
    findByPk
      .mockResolvedValueOnce(targetSlot)
      .mockResolvedValueOnce({ id: 12, tables: [] });
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: 12 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: "Source slot has no assigned tables to copy",
    });
    expect(targetSlot.setTables).not.toHaveBeenCalled();
    expect(targetSlot.update).not.toHaveBeenCalled();
  });

  it.each([
    { sourceSlot: { id: 12 }, description: "missing" },
    { sourceSlot: { id: 12, tables: null }, description: "null" },
  ])(
    "treats $description source tables as empty",
    async ({ sourceSlot }) => {
      const targetSlot = { id: 41, setTables: vi.fn(), update: vi.fn() };
      findByPk.mockResolvedValueOnce(targetSlot).mockResolvedValueOnce(sourceSlot);
      const req = mockReq({
        params: { id: 41 },
        body: { sourceSlotId: 12 },
      });
      const res = mockRes();

      await copyTablesFromSlot(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: "Source slot has no assigned tables to copy",
      });
      expect(targetSlot.setTables).not.toHaveBeenCalled();
      expect(targetSlot.update).not.toHaveBeenCalled();
    },
  );

  it("should copy source tables and recalculate target capacity", async () => {
    const sourceTables = [
      { id: 1, seats: 2 },
      { id: 2, seats: 4 },
    ];
    const targetSlot = { id: 41, setTables: vi.fn(), update: vi.fn() };
    const updatedSlot = { id: 41, totalCapacity: 6, tables: sourceTables };
    findByPk
      .mockResolvedValueOnce(targetSlot)
      .mockResolvedValueOnce({ id: 12, tables: sourceTables })
      .mockResolvedValueOnce(updatedSlot);
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: 12 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(targetSlot.setTables).toHaveBeenCalledWith(sourceTables);
    expect(targetSlot.update).toHaveBeenCalledWith({ totalCapacity: 6 });
    expect(findByPk).toHaveBeenNthCalledWith(3, 41, expect.any(Object));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should return 500 when copying tables fails", async () => {
    findByPk.mockRejectedValue(new Error("Database error"));
    const req = mockReq({ params: { id: 41 }, body: { sourceSlotId: 12 } });
    const res = mockRes();

    await copyTablesFromSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: "Failed to copy tables from slot",
    });
  });

  // slots overlap
  // CREATE SLOT
  it("should return 409 when creating a slot that overlaps an existing slot", async () => {
    findAll.mockResolvedValue([
      {
        id: 1,
        date: "2024-06-01",
        startTime: "12:00:00",
        duration: 120,
      },
    ]);

    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "13:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(findAll).toHaveBeenCalledWith({ where: { date: "2024-06-01", status: NOT_ARCHIVED } });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({error: "Slot overlaps with an existing slot"});

    expect(create).not.toHaveBeenCalled();
  });

  it("should allow creating a slot that starts when another slot ends", async () => {
    findAll.mockResolvedValue([
      {
        id: 1,
        date: "2024-06-01",
        startTime: "12:00:00",
        duration: 120,
      },
    ]);

    const newSlot = {
      id: 10,
      setTables: vi.fn(),
    };

    findByPk.mockResolvedValue({ id: 10 });
    create.mockResolvedValue(newSlot);

    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "14:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(create).toHaveBeenCalledWith({
      date: "2024-06-01",
      startTime: "14:00",
      duration: 60,
      meal: "LUNCH",
      totalCapacity: 4,
      status: "OPEN",
    });

    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("should check overlapping slots only on the requested date", async () => {
    const newSlot = {
      id: 10,
      setTables: vi.fn(),
    };

    findAll.mockResolvedValue([]);
    findByPk.mockResolvedValue({ id: 10 });
    create.mockResolvedValue(newSlot);

    const req = mockReq({
      body: {
        date: "2024-06-02",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(findAll).toHaveBeenCalledWith({
      where: { date: "2024-06-02", status: NOT_ARCHIVED },
    });

    expect(create).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
  });

  // UPDATE SLOT
  it("should return 409 when updating a slot causes an overlap", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "15:00",
      duration: 60,
      update: vi.fn(),
    };

    findByPk.mockResolvedValue(slot);

    findAll.mockResolvedValue([
      {
        id: 7,
        date: "2024-06-01",
        startTime: "12:00:00",
        duration: 120,
      },
    ]);

    const req = mockReq({
      params: { id: "42" },
      body: {
        startTime: "13:00",
      },
    });

    const res = mockRes();

    await updateSlot(req, res);

    expect(findAll).toHaveBeenCalledWith({
      where: { date: "2024-06-01", status: NOT_ARCHIVED },
    });

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: "Slot overlaps with an existing slot",
    });

    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should allow updating a slot to start when another slot ends", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "15:00",
      duration: 60,
      update: vi.fn(),
    };

    const updatedSlot = {
      id: 42,
      date: "2024-06-01",
      startTime: "14:00",
      duration: 60,
    };

    findByPk
      .mockResolvedValueOnce(slot)
      .mockResolvedValueOnce(updatedSlot);

    findAll.mockResolvedValue([
      {
        id: 7,
        date: "2024-06-01",
        startTime: "12:00:00",
        duration: 120,
      },
    ]);

    const req = mockReq({
      params: { id: "42" },
      body: {
        startTime: "14:00",
      },
    });

    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.update).toHaveBeenCalledWith({
      startTime: "14:00",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  it("should ignore the slot itself when checking overlaps on update", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "12:00",
      duration: 60,
      update: vi.fn(),
    };

    const updatedSlot = {
      id: 42,
      date: "2024-06-01",
      startTime: "12:00",
      duration: 60,
      status: "CLOSED",
    };

    findByPk
      .mockResolvedValueOnce(slot)
      .mockResolvedValueOnce(updatedSlot);

    // findAll also returns the slot currently being updated.
    findAll.mockResolvedValue([
      {
        id: 42,
        date: "2024-06-01",
        startTime: "12:00:00",
        duration: 60,
      },
    ]);

    const req = mockReq({
      params: { id: "42" },
      body: {
        status: "CLOSED",
      },
    });

    const res = mockRes();

    await updateSlot(req, res);

    expect(slot.update).toHaveBeenCalledWith({
      status: "CLOSED",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(updatedSlot);
  });

  // MH-78: additional overlapping-slot cases
  it("should return 409 when the new slot fully contains an existing slot", async () => {
    findAll.mockResolvedValue([
      { id: 1, date: "2024-06-01", startTime: "12:30:00", duration: 30 },
    ]);

    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 120,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: "Slot overlaps with an existing slot",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("should not touch tables when creating an overlapping slot", async () => {
    findAll.mockResolvedValue([
      { id: 1, date: "2024-06-01", startTime: "12:00:00", duration: 60 },
    ]);

    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "12:00",
        duration: 60,
        meal: "LUNCH",
        tableIds: [1, 2],
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(findAllTables).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("should allow creating a slot contiguous on both sides (12-13, 13-14, 14-15)", async () => {
    findAll.mockResolvedValue([
      { id: 1, date: "2024-06-01", startTime: "12:00:00", duration: 60 },
      { id: 2, date: "2024-06-01", startTime: "14:00:00", duration: 60 },
    ]);
    create.mockResolvedValue({ id: 10, setTables: vi.fn() });
    findByPk.mockResolvedValue({ id: 10 });

    const req = mockReq({
      body: {
        date: "2024-06-01",
        startTime: "13:00",
        duration: 60,
        meal: "LUNCH",
        totalCapacity: 4,
      },
    });
    const res = mockRes();

    await createSlot(req, res);

    expect(create).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("should return 409 when extending only the duration makes the slot overlap the next one", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "12:00:00",
      duration: 60,
      update: vi.fn(),
      setTables: vi.fn(),
    };
    findByPk.mockResolvedValue(slot);
    findAll.mockResolvedValue([
      slot,
      { id: 7, date: "2024-06-01", startTime: "13:00:00", duration: 60 },
    ]);

    const req = mockReq({ params: { id: "42" }, body: { duration: 90 } });
    const res = mockRes();

    await updateSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: "Slot overlaps with an existing slot",
    });
    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should check overlaps on the new date when moving a slot to another day", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "12:00:00",
      duration: 60,
      update: vi.fn(),
      setTables: vi.fn(),
    };
    findByPk.mockResolvedValue(slot);
    findAll.mockResolvedValue([
      { id: 9, date: "2024-06-02", startTime: "12:30:00", duration: 60 },
    ]);

    const req = mockReq({ params: { id: "42" }, body: { date: "2024-06-02" } });
    const res = mockRes();

    await updateSlot(req, res);

    expect(findAll).toHaveBeenCalledWith({ where: { date: "2024-06-02", status: NOT_ARCHIVED } });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(slot.update).not.toHaveBeenCalled();
  });

  it("should not change tables when an update is rejected for overlap", async () => {
    const slot = {
      id: 42,
      date: "2024-06-01",
      startTime: "15:00:00",
      duration: 60,
      update: vi.fn(),
      setTables: vi.fn(),
    };
    findByPk.mockResolvedValue(slot);
    findAll.mockResolvedValue([
      { id: 7, date: "2024-06-01", startTime: "12:00:00", duration: 120 },
    ]);

    const req = mockReq({
      params: { id: "42" },
      body: { startTime: "12:30", tableIds: [1, 2] },
    });
    const res = mockRes();

    await updateSlot(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(findAllTables).not.toHaveBeenCalled();
    expect(slot.setTables).not.toHaveBeenCalled();
    expect(slot.update).not.toHaveBeenCalled();
  });
});
