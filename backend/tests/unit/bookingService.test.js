import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op } from "sequelize";

const {
  findByPkUser,
  findByPkBooking,
  findOneUser,
  findByPkSlot,
  findAllBooking,
  findOne,
  sum,
  create,
  destroyBookingTables,
  createUser,
  bulkCreate,
} = vi.hoisted(() => ({
  findByPkUser: vi.fn(),
  findByPkBooking: vi.fn(),
  findOneUser: vi.fn(),
  findByPkSlot: vi.fn(),
  findAllBooking: vi.fn(),
  findOne: vi.fn(),
  sum: vi.fn(),
  create: vi.fn(),
  destroyBookingTables: vi.fn(),
  createUser: vi.fn(),
  bulkCreate: vi.fn(),
}));

const { transaction } = vi.hoisted(() => ({
  transaction: vi.fn((_options, callback) => callback({})),
}));

const { findFreeTables } = vi.hoisted(() => ({
  findFreeTables: vi.fn(),
}));

const { splitParty } = vi.hoisted(() => ({
  splitParty: vi.fn(),
}));

vi.mock("../../src/db/index.js", () => ({
  sequelize: { transaction },
  models: {
    User: { findByPk: findByPkUser, findOne: findOneUser, create: createUser },
    Slot: { findByPk: findByPkSlot },
    Booking: {
      findByPk: findByPkBooking,
      findOne,
      findAll: findAllBooking,
      sum,
      create,
    },
    BookingTable: { destroy: destroyBookingTables, bulkCreate },
    DiningTable: {},
  },
}));

vi.mock("../../src/services/tableAvailability.js", () => ({
  findFreeTables,
}));

vi.mock("../../src/services/partySplit.js", () => ({
  splitParty,
}));

import {
  createBookingByStaff,
  createBookingForHiker,
  getHikerBookings,
  getStaffBookingsForSlot,
  modifyBookingForHiker,
  modifyBookingByStaff,
  reassignBookingTables,
  BookingError,
} from "../../src/services/bookingService.js";

const validInput = {
  hikerId: 1,
  slotId: 10,
  numberOfPeople: 4,
};

const futureSlot = {
  date: "2099-01-01",
  startTime: "20:00:00",
  status: "OPEN",
  totalCapacity: 10,
};

async function expectBookingError(promise, status, message) {
  await expect(promise).rejects.toBeInstanceOf(BookingError);
  await expect(promise).rejects.toMatchObject({ status, message });
}

beforeEach(() => {
  vi.clearAllMocks();

  transaction.mockReset();
  transaction.mockImplementation((_options, callback) => callback({}));

  findOne.mockResolvedValue(null); //by default: the hiker doesn't have a reservation
});

describe("getHikerBookings", () => {
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "not-an-id", "0"])(
    "rejects invalid hiker IDs (%#)",
    async (id) => {
      await expectBookingError(getHikerBookings(id), 400, "Invalid hiker ID");

      expect(findAllBooking).not.toHaveBeenCalled();
    },
  );

  it("returns all bookings by default without a slot date filter", async () => {
    findAllBooking.mockResolvedValue([]);

    await expect(getHikerBookings(7)).resolves.toEqual([]);

    const query = findAllBooking.mock.calls[0][0];
    const slotInclude = query.include.find((include) => include.as === "slot");

    expect(slotInclude.where).toBeUndefined();
    expect(slotInclude.required).toBeUndefined();
  });

  it("queries future bookings including later slots today", async () => {
    vi.useFakeTimers();

    try {
      vi.setSystemTime(new Date("2030-06-10T14:30:00"));

      findAllBooking.mockResolvedValue([]);

      await expect(
        getHikerBookings(7, { upcomingOnly: true }),
      ).resolves.toEqual([]);

      const query = findAllBooking.mock.calls[0][0];

      const slotInclude = query.include.find(
        (include) => include.as === "slot",
      );

      expect(slotInclude.where).toEqual({
        [Op.or]: [
          { date: { [Op.gt]: "2030-06-10" } },
          {
            date: "2030-06-10",
            startTime: { [Op.gt]: "14:30:00" },
          },
        ],
      });

      expect(slotInclude.required).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("maps Sequelize booking values and their associated slot and tables", async () => {
    findAllBooking.mockResolvedValue([
      {
        toJSON: () => ({
          id: 12,
          hikerId: 7,
          slotId: 10,
          numberOfPeople: 2,
          status: "CONFIRMED",
          allergyFlag: true,
          allergyDescription: "Peanuts",
          dietaryRequirements: [
            { description: "Vegetarian", allergies: false },
          ],
          modifiedByStaffAt: "2099-11-22T13:45:00.000Z",
          slot: {
            id: 10,
            date: "2099-11-23",
            startTime: "12:00:00",
            duration: 90,
            meal: "LUNCH",
            totalCapacity: 20,
            status: "OPEN",
            ignoredSlotProperty: true,
          },
          tables: [
            {
              id: 4,
              tableNumber: 2,
              seats: 4,
              BookingTable: { allocatedSeats: 2 },
              ignoredTableProperty: true,
            },
          ],
          ignoredBookingProperty: true,
        }),
      },
    ]);

    await expect(getHikerBookings(7)).resolves.toEqual([
      {
        id: 12,
        hikerId: 7,
        slotId: 10,
        numberOfPeople: 2,
        status: "CONFIRMED",
        allergyFlag: true,
        allergyDescription: "Peanuts",
        dietaryRequirements: [{ description: "Vegetarian", allergies: false }],
        modifiedByStaffAt: "2099-11-22T13:45:00.000Z",
        slot: {
          id: 10,
          date: "2099-11-23",
          startTime: "12:00:00",
          duration: 90,
          meal: "LUNCH",
          totalCapacity: 20,
          status: "OPEN",
        },
        tables: [
          {
            id: 4,
            tableNumber: 2,
            seats: 4,
            allocatedSeats: 2,
          },
        ],
      },
    ]);
  });

  it("maps plain booking objects and defaults missing associations and requirements", async () => {
    findAllBooking.mockResolvedValue([
      {
        id: 13,
        hikerId: 7,
        slotId: 11,
        numberOfPeople: 1,
        status: "CONFIRMED",
        allergyFlag: false,
        allergyDescription: null,
        slot: null,
      },
    ]);

    await expect(getHikerBookings(7)).resolves.toEqual([
      {
        id: 13,
        hikerId: 7,
        slotId: 11,
        numberOfPeople: 1,
        status: "CONFIRMED",
        allergyFlag: false,
        allergyDescription: null,
        dietaryRequirements: [],
        slot: null,
        tables: [],
      },
    ]);
  });
});

describe("createBookingForHiker", () => {
  it("rejects an invalid party size", async () => {
    await expectBookingError(
      createBookingForHiker({ ...validInput, numberOfPeople: 0 }),
      400,
      "Invalid party size",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a non-integer party size", async () => {
    await expectBookingError(
      createBookingForHiker({ ...validInput, numberOfPeople: 2.5 }),
      400,
      "Invalid party size",
    );
  });

  it("rejects an invalid slot id", async () => {
    await expectBookingError(
      createBookingForHiker({ ...validInput, slotId: 0 }),
      400,
      "Invalid slot ID",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean allergy flag", async () => {
    await expectBookingError(
      createBookingForHiker({ ...validInput, allergyFlag: "yes" }),
      400,
      "Invalid allergy flag",
    );
  });

  it("rejects a missing allergy description when allergyFlag is true", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        allergyFlag: true,
        allergyDescription: "   ",
      }),
      400,
      "Allergy description is required",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects when the hiker does not exist or is not a HIKER", async () => {
    findByPkUser.mockResolvedValue(null);

    await expectBookingError(
      createBookingForHiker(validInput),
      403,
      "Invalid hiker",
    );

    findByPkUser.mockResolvedValue({ role: "WARDEN" });
    await expectBookingError(
      createBookingForHiker(validInput),
      403,
      "Invalid hiker",
    );
  });

  it("rejects when the slot does not exist", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(null);

    await expectBookingError(
      createBookingForHiker(validInput),
      404,
      "Slot not found",
    );
  });

  it("rejects when the slot is not OPEN", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue({ status: "CLOSED", totalCapacity: 20 });

    await expectBookingError(
      createBookingForHiker(validInput),
      409,
      "Slot is not available",
    );
  });

  it("rejects when the party exceeds the remaining slot capacity", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(8);

    await expectBookingError(
      createBookingForHiker({ ...validInput, numberOfPeople: 4 }),
      409,
      "Insufficient slot capacity",
    );
  });

  it("treats a null booked-seats sum (no existing bookings) as zero", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue({ ...futureSlot, totalCapacity: 4 });
    sum.mockResolvedValue(null);
    findFreeTables.mockResolvedValue([{ id: 1, tableNumber: 1, seats: 4 }]);
    splitParty.mockReturnValue([
      { id: 1, tableNumber: 1, seats: 4, allocatedSeats: 4 },
    ]);
    create.mockResolvedValue({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    await expect(
      createBookingForHiker({ ...validInput, numberOfPeople: 4 }),
    ).resolves.toMatchObject({
      id: 99,
    });
  });

  it("rejects when no table combination can seat the party", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);
    findFreeTables.mockResolvedValue([]);
    splitParty.mockReturnValue(null);

    await expectBookingError(
      createBookingForHiker(validInput),
      409,
      "Not enough available table seats",
    );
    expect(create).not.toHaveBeenCalled();
  });

  it("creates the booking and persists the allocated tables", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);
    const tables = [
      { id: 1, tableNumber: 4, seats: 4, allocatedSeats: 4 },
      { id: 2, tableNumber: 6, seats: 2, allocatedSeats: 2 },
    ];
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);
    create.mockResolvedValue({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 6,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    const result = await createBookingForHiker({
      ...validInput,
      numberOfPeople: 6,
    });

    expect(result).toEqual({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 6,
      status: "CONFIRMED",
      tables: [
        { id: 1, tableNumber: 4, allocatedSeats: 4 },
        { id: 2, tableNumber: 6, allocatedSeats: 2 },
      ],
    });

    expect(bulkCreate).toHaveBeenCalledWith(
      [
        { bookingId: 99, tableId: 1, allocatedSeats: 4 },
        { bookingId: 99, tableId: 2, allocatedSeats: 2 },
      ],
      expect.objectContaining({ validate: true }),
    );
  });

  it("stores a trimmed allergy description when allergyFlag is true", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);
    const tables = [{ id: 1, tableNumber: 4, seats: 4, allocatedSeats: 4 }];
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);
    create.mockResolvedValue({
      id: 100,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    await createBookingForHiker({
      ...validInput,
      numberOfPeople: 4,
      allergyFlag: true,
      allergyDescription: "  nuts  ",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        allergyFlag: true,
        allergyDescription: "nuts",
      }),
      expect.anything(),
    );
  });

  it("rejects a non-array dietaryRequirements", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: "vegetarian",
      }),
      400,
      "dietaryRequirements must be an array",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a dietaryRequirements entry that is not an object", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: ["vegetarian"],
      }),
      400,
      "Each dietary requirement must be an object",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a dietaryRequirements entry with a non-boolean allergies flag", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: [{ allergies: "yes", description: "vegetarian" }],
      }),
      400,
      "Each dietary requirement must have an allergies boolean",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a dietaryRequirements entry with a blank description", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: [{ allergies: false, description: "   " }],
      }),
      400,
      "Each dietary requirement must have a non-empty description",
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("trims and persists the dietary requirements list", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);
    const tables = [{ id: 1, tableNumber: 4, seats: 4, allocatedSeats: 4 }];
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);
    create.mockResolvedValue({
      id: 101,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    await createBookingForHiker({
      ...validInput,
      numberOfPeople: 4,
      dietaryRequirements: [
        { allergies: true, description: "  1 vegan, peanut allergy  " },
        { allergies: false, description: "2 vegetarians" },
      ],
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        dietaryRequirements: [
          { allergies: true, description: "1 vegan, peanut allergy" },
          { allergies: false, description: "2 vegetarians" },
        ],
      }),
      expect.anything(),
    );
  });

  it("rejects when the allocated seats do not add up to the party size", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);
    const tables = [{ id: 1, tableNumber: 4, seats: 4, allocatedSeats: 3 }];
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);

    await expect(
      createBookingForHiker({ ...validInput, numberOfPeople: 4 }),
    ).rejects.toThrow("Invalid table allocation");
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a booking made less than 2 hours before the slot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-10T18:30:00"));

    findByPkUser.mockResolvedValue({ role: "HIKER" });

    findByPkSlot.mockResolvedValue({
      date: "2030-06-10",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });

    await expectBookingError(
      createBookingForHiker(validInput),
      409,
      "Booking deadline has passed",
    );

    expect(create).not.toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("allows a booking exactly 2 hours before the slot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-10T18:00:00"));

    findByPkUser.mockResolvedValue({ role: "HIKER" });

    findByPkSlot.mockResolvedValue({
      date: "2030-06-10",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });

    findOne.mockResolvedValue(null);
    sum.mockResolvedValue(0);

    const tables = [
      {
        id: 1,
        tableNumber: 1,
        seats: 4,
        allocatedSeats: 4,
      },
    ];

    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);

    create.mockResolvedValue({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });

    bulkCreate.mockResolvedValue([]);

    await expect(createBookingForHiker(validInput)).resolves.toMatchObject({
      id: 99,
    });

    vi.useRealTimers();
  });

  it("rejects when the hiker already has an active booking for the slot", async () => {
    findByPkUser.mockResolvedValue({
      role: "HIKER",
    });

    findByPkSlot.mockResolvedValue(futureSlot);

    findOne.mockResolvedValue({
      id: 50,
      hikerId: 1,
      slotId: 10,
      status: "CONFIRMED",
    });

    await expectBookingError(
      createBookingForHiker(validInput),
      409,
      "Hiker already has a booking for this slot",
    );

    expect(sum).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});

// TESTS MH-29: Concurren bookings
describe("MH-29 concurrent booking transaction handling", () => {
  //checks if SQLITE_BUSY starts a retry, as intended
  it("retries the booking transaction when SQLite is busy", async () => {
    const busyError = new Error("database is locked");
    busyError.original = {
      code: "SQLITE_BUSY",
    };

    transaction
      .mockRejectedValueOnce(busyError)
      .mockImplementationOnce((_options, callback) => callback({}));

    findByPkUser.mockResolvedValue({ role: "HIKER" });

    findByPkSlot.mockResolvedValue(futureSlot);

    sum.mockResolvedValue(0);

    const tables = [
      {
        id: 1,
        tableNumber: 1,
        seats: 4,
        allocatedSeats: 4,
      },
    ];

    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);

    create.mockResolvedValue({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });

    bulkCreate.mockResolvedValue([]);

    const result = await createBookingForHiker(validInput);

    expect(result.id).toBe(99);

    expect(transaction).toHaveBeenCalledTimes(2);
  });

  //checks that a generic error (not SQLITE-BUSY) doesn't trigger a retry
  it("does not retry non-SQLite-busy errors", async () => {
    const error = new Error("Unexpected database error");

    transaction.mockRejectedValueOnce(error);

    await expect(createBookingForHiker(validInput)).rejects.toBe(error);

    expect(transaction).toHaveBeenCalledTimes(1);
  });

  //checks that, after re-trying for "MAX_BUSY_RETRIES", an error is trown
  it("returns 503 when SQLite remains busy after all retries", async () => {
    const busyError = new Error("database is locked");
    busyError.original = {
      code: "SQLITE_BUSY",
    };

    transaction.mockRejectedValue(busyError);

    await expect(createBookingForHiker(validInput)).rejects.toMatchObject({
      status: 503,
      message: "Booking service temporarily busy",
    });

    expect(transaction).toHaveBeenCalledTimes(5); //5 because by default MAX_BUSY_RETRIES = 4
  });
});

describe("MH-61 party requirements", () => {
  it.each([[null], [[]]])(
    "rejects an invalid dietary requirement object",
    async (invalidRequirement) => {
      await expectBookingError(
        createBookingForHiker({
          ...validInput,
          dietaryRequirements: [invalidRequirement],
        }),
        400,
        "Each dietary requirement must be an object",
      );

      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it("rejects a dietary requirement with missing allergies", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: [{ description: "1 vegan" }],
      }),
      400,
      "Each dietary requirement must have an allergies boolean",
    );

    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a dietary requirement with a non-string description", async () => {
    await expectBookingError(
      createBookingForHiker({
        ...validInput,
        dietaryRequirements: [
          {
            allergies: false,
            description: 42,
          },
        ],
      }),
      400,
      "Each dietary requirement must have a non-empty description",
    );

    expect(transaction).not.toHaveBeenCalled();
  });

  it("accepts an omitted dietary requirements list", async () => {
    findByPkUser.mockResolvedValue({ role: "HIKER" });
    findByPkSlot.mockResolvedValue(futureSlot);
    sum.mockResolvedValue(0);

    const tables = [
      {
        id: 1,
        tableNumber: 1,
        seats: 4,
        allocatedSeats: 4,
      },
    ];

    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue(tables);

    create.mockResolvedValue({
      id: 102,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 4,
      status: "CONFIRMED",
    });

    bulkCreate.mockResolvedValue([]);

    await createBookingForHiker(validInput);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        dietaryRequirements: [],
      }),
      expect.anything(),
    );
  });
});

describe("validatesStaffHiker", () => {
  it.each([
    [null, "Hiker information is required"],
    [1, "Hiker information is required"],
    [[1], "Hiker information is required"],
  ])("rejects invalid hiker input %#", async (hiker, message) => {
    await expectBookingError(
      createBookingByStaff({ hiker, slotId: 10, numberOfPeople: 1 }),
      400,
      message,
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([{ mode: "EXISTING" }, { mode: "EXISTING", id: -1 }])(
    "validates hiker id if EXISTING",
    async (hiker) => {
      await expectBookingError(
        createBookingByStaff({
          hiker,
          slotId: 10,
          numberOfPeople: 1,
        }),
        400,
        "Invalid hiker ID",
      );
    },
  );

  it("rejects invalid email when FULL mode", async () => {
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "FULL", email: "invalid-email" },
        slotId: 10,
        numberOfPeople: 1,
      }),
      400,
      "Invalid email format",
    );
  });

  it.each([
    {
      hiker: {
        mode: "FULL",
        email: " ",
        firstName: "John",
        lastName: "Doe",
        phone: "1234567890",
      },
      fieldName: "Email",
    },
    {
      hiker: {
        mode: "FULL",
        email: "mario.rossi@mail.com",
        firstName: " ",
        lastName: "Doe",
        phone: "1234567890",
      },
      fieldName: "First name",
    },
    {
      hiker: {
        mode: "FULL",
        email: "mario.rossi@mail.com",
        firstName: "Mario",
        lastName: " ",
        phone: "1234567890",
      },
      fieldName: "Last name",
    },
    {
      hiker: {
        mode: "FULL",
        email: "mario.rossi@polito.it",
        firstName: "Mario",
        lastName: "Rossi",
        phone: " ",
      },
      fieldName: "Mobile number",
    },
  ])(
    "rejects invalid required fields when FULL mode %#",
    async ({ hiker, fieldName }) => {
      await expectBookingError(
        createBookingByStaff({
          hiker,
          slotId: 10,
          numberOfPeople: 1,
        }),
        400,
        `${fieldName} is required`,
      );
    },
  );

  it.each([undefined, null, 123, "  "])(
    "rejects an invalid required name in QUICK mode (%#)",
    async (firstName) => {
      await expectBookingError(
        createBookingByStaff({
          hiker: {
            mode: "QUICK",
            firstName,
            lastName: "Doe",
            phone: "1234567890",
          },
          slotId: 10,
          numberOfPeople: 1,
        }),
        400,
        "Name is required",
      );
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it("rejects invalid mode", async () => {
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "INVALID" },
        slotId: 10,
        numberOfPeople: 1,
      }),
      400,
      "Hiker mode must be EXISTING, FULL or QUICK",
    );
  });

  it("rejects invalid slot id", async () => {
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "EXISTING", id: 1 },
        slotId: 0,
        numberOfPeople: 1,
      }),
      400,
      "Invalid slot ID",
    );
  });

  it("rejects invalid party size", async () => {
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "EXISTING", id: 1 },
        slotId: 10,
        numberOfPeople: 0,
      }),
      400,
      "Invalid party size",
    );
  });

  it("rejects invalid number of people when not an integer", async () => {
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "EXISTING", id: 1 },
        slotId: 10,
        numberOfPeople: 2.5,
      }),
      400,
      "Invalid party size",
    );
  });

  it("returns 404 if the hiker does not exist when mode is EXISTING", async () => {
    findByPkUser.mockResolvedValue(null);
    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "EXISTING", id: 1 },
        slotId: 10,
        numberOfPeople: 1,
      }),
      404,
      "Hiker not found",
    );
  });

  it("returns 409 if hiker mode is FULL and hiker exists", async () => {
    findOneUser.mockResolvedValue({ id: 1, role: "HIKER" });
    await expectBookingError(
      createBookingByStaff({
        hiker: {
          mode: "FULL",
          email: "email@email.com",
          firstName: "John",
          lastName: "Doe",
          phone: "1234567890",
        },
        slotId: 10,
        numberOfPeople: 1,
      }),
      409,
      "A user with this email is already registered",
    );
  });

  it("returns 409 if slot have already started", async () => {
    findOneUser.mockResolvedValue({ id: 1, role: "HIKER" });
    findByPkSlot.mockResolvedValue({
      date: "2030-06-10",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-10T21:00:00"));

    await expectBookingError(
      createBookingByStaff({
        hiker: { mode: "EXISTING", id: 1 },
        slotId: 10,
        numberOfPeople: 1,
      }),
      409,
      "Slot has already started",
    );
  });

  it("reserves a booking for an existing hiker", async () => {
    const tables = [{ id: 1, tableNumber: 4, seats: 4 }];
    findByPkUser.mockResolvedValue({
      id: 1,
      firstName: "John",
      lastName: "Doe",
      email: "john.doe@mail.com",
      phone: "1234567890",
      isTemporary: false,
      role: "HIKER",
    });
    findByPkSlot.mockResolvedValue({
      id: 10,
      date: "2099-01-01",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });
    sum.mockResolvedValue(0);
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue([{ ...tables[0], allocatedSeats: 1 }]);
    create.mockResolvedValue({
      id: 99,
      hikerId: 1,
      slotId: 10,
      numberOfPeople: 1,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    const res = await createBookingByStaff({
      hiker: { mode: "EXISTING", id: 1 },
      slotId: 10,
      numberOfPeople: 1,
    });
    expect(res).toEqual(
      expect.objectContaining({
        booking: expect.objectContaining({
          hikerId: 1,
          slotId: 10,
          numberOfPeople: 1,
        }),
        hiker: expect.objectContaining({
          id: 1,
          firstName: "John",
          lastName: "Doe",
          email: "john.doe@mail.com",
          phone: "1234567890",
          isTemporary: false,
        }),
        generatedPassword: null,
      }),
    );
  });

  it("reserves a booking for a FULL new hiker", async () => {
    const tables = [{ id: 1, tableNumber: 4, seats: 4 }];
    findOneUser.mockResolvedValue(null);
    findByPkSlot.mockResolvedValue({
      id: 10,
      date: "2099-01-01",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });
    sum.mockResolvedValue(0);
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue([{ ...tables[0], allocatedSeats: 1 }]);
    createUser.mockResolvedValue({
      id: 2,
      firstName: "John",
      lastName: "Doe",
      email: "john.doe@mail.com",
      phone: "1234567890",
      isTemporary: false,
    });
    create.mockResolvedValue({
      id: 99,
      hikerId: 2,
      slotId: 10,
      numberOfPeople: 1,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    const res = await createBookingByStaff({
      hiker: {
        mode: "FULL",
        firstName: "John",
        lastName: "Doe",
        email: "john.doe@mail.com",
        phone: "1234567890",
      },
      slotId: 10,
      numberOfPeople: 1,
    });

    expect(res).toEqual(
      expect.objectContaining({
        booking: expect.objectContaining({
          hikerId: 2,
          slotId: 10,
          numberOfPeople: 1,
        }),
        hiker: expect.objectContaining({
          firstName: "John",
          lastName: "Doe",
          email: "john.doe@mail.com",
          phone: "1234567890",
          isTemporary: false,
        }),
        generatedPassword: expect.any(String),
      }),
    );
  });

  it("reserves a booking for a QUICK new hiker", async () => {
    const tables = [{ id: 1, tableNumber: 4, seats: 4 }];
    findByPkUser.mockResolvedValue(null);
    findByPkSlot.mockResolvedValue({
      id: 10,
      date: "2099-01-01",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    });
    sum.mockResolvedValue(0);
    findFreeTables.mockResolvedValue(tables);
    splitParty.mockReturnValue([{ ...tables[0], allocatedSeats: 1 }]);
    createUser.mockResolvedValue({
      id: 3,
      firstName: "John",
      lastName: "Doe",
      email: null,
      phone: "1234567890",
      isTemporary: true,
    });
    create.mockResolvedValue({
      id: 99,
      hikerId: 3,
      slotId: 10,
      numberOfPeople: 1,
      status: "CONFIRMED",
    });
    bulkCreate.mockResolvedValue([]);

    const res = await createBookingByStaff({
      hiker: {
        mode: "QUICK",
        firstName: "John",
        lastName: "Doe",
        phone: "1234567890",
      },
      slotId: 10,
      numberOfPeople: 1,
    });

    expect(res).toEqual(
      expect.objectContaining({
        booking: expect.objectContaining({
          hikerId: 3,
          slotId: 10,
          numberOfPeople: 1,
        }),
        hiker: expect.objectContaining({
          firstName: "John",
          lastName: "Doe",
          email: null,
          phone: "1234567890",
          isTemporary: true,
        }),
        generatedPassword: null,
      }),
    );
  });

  it.each([
    {
      hiker: {
        mode: "QUICK",
        firstName: "John",
        lastName: 123,
        phone: "34569205943",
      },
      fieldName: "Last name",
    },
    {
      hiker: { mode: "QUICK", firstName: "John", lastName: "Doe", phone: [] },
      fieldName: "Phone",
    },
  ])("rejects optional fields if invalid", async ({ hiker, fieldName }) => {
    await expectBookingError(
      createBookingByStaff({
        hiker,
        slotId: 10,
        numberOfPeople: 0,
      }),
      400,
      `${fieldName} must be a string`,
    );
  });

  it.each([
    {
      hiker: {
        mode: "QUICK",
        firstName: " John ",
        phone: " 34569205943 ",
      },
      expectedLastName: "",
      expectedPhone: "34569205943",
    },
    {
      hiker: { mode: "QUICK", firstName: " John ", lastName: " Doe " },
      expectedLastName: "Doe",
      expectedPhone: null,
    },
    {
      hiker: {
        mode: "QUICK",
        firstName: " John ",
        lastName: null,
        phone: null,
      },
      expectedLastName: "",
      expectedPhone: null,
    },
    {
      hiker: {
        mode: "QUICK",
        firstName: " John ",
        lastName: " ",
        phone: " ",
      },
      expectedLastName: "",
      expectedPhone: null,
    },
  ])(
    "accepts optional fields in QUICK mode",
    async ({ hiker, expectedLastName, expectedPhone }) => {
      const tables = [{ id: 1, tableNumber: 4, seats: 4 }];
      findByPkSlot.mockResolvedValue({
        id: 10,
        date: "2099-01-01",
        startTime: "20:00:00",
        status: "OPEN",
        totalCapacity: 10,
      });
      sum.mockResolvedValue(0);
      findFreeTables.mockResolvedValue(tables);
      splitParty.mockReturnValue([{ ...tables[0], allocatedSeats: 1 }]);
      createUser.mockImplementation(async (user) => ({ id: 3, ...user }));
      create.mockResolvedValue({
        id: 99,
        hikerId: 3,
        slotId: 10,
        numberOfPeople: 1,
        status: "CONFIRMED",
      });
      bulkCreate.mockResolvedValue([]);

      const result = await createBookingByStaff({
        hiker,
        slotId: 10,
        numberOfPeople: 1,
      });

      expect(createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: "John",
          lastName: expectedLastName,
          email: null,
          phone: expectedPhone,
          isTemporary: true,
        }),
        expect.anything(),
      );
      expect(result.generatedPassword).toBeNull();
    },
  );
});

describe("modifyBookingForHiker 48-hour deadline", () => {
  it.each([
    {
      slot: { date: "2030-06-11", startTime: "12:00:00" },
      label: "less than 48 hours remain",
    },
    {
      slot: { date: "not-a-date", startTime: "12:00:00" },
      label: "the slot date is invalid",
    },
  ])("rejects modifications when $label", async ({ slot }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-10T12:00:00"));

    try {
      const booking = {
        id: 21,
        hikerId: 7,
        slotId: 10,
        numberOfPeople: 2,
        status: "CONFIRMED",
        allergyFlag: false,
        allergyDescription: null,
        dietaryRequirements: [],
        update: vi.fn(),
      };
      findByPkBooking.mockResolvedValue(booking);
      findByPkSlot.mockResolvedValue(slot);

      await expectBookingError(
        modifyBookingForHiker({ bookingId: 21, hikerId: 7 }),
        409,
        "Booking deadline has passed",
      );

      expect(booking.update).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("modifyBookingForHiker", () => {
  it("updates all booking fields when the booked-seat sum is null", async () => {
    const booking = {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 2,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      update: vi.fn(),
    };
    const targetSlot = {
      id: 11,
      date: "2099-01-03",
      startTime: "20:00:00",
      status: "OPEN",
      totalCapacity: 10,
    };
    const table = { id: 5, tableNumber: 2, seats: 4 };
    const allocatedTable = { ...table, allocatedSeats: 3 };
    const updatedBooking = {
      id: 21,
      hikerId: 7,
      slotId: 11,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: true,
      allergyDescription: "Peanut allergy",
      dietaryRequirements: [
        { allergies: true, description: "Vegetarian" },
      ],
      slot: targetSlot,
      tables: [
        {
          ...table,
          BookingTable: { allocatedSeats: 3 },
        },
      ],
    };

    findByPkBooking
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(updatedBooking);
    findByPkSlot
      .mockResolvedValueOnce({
        id: 10,
        date: "2099-01-01",
        startTime: "20:00:00",
        status: "OPEN",
        totalCapacity: 10,
      })
      .mockResolvedValueOnce(targetSlot);
    sum.mockResolvedValue(null);
    findFreeTables.mockResolvedValue([table]);
    splitParty.mockReturnValue([allocatedTable]);

    await expect(
      modifyBookingForHiker({
        bookingId: 21,
        hikerId: 7,
        slotId: 11,
        numberOfPeople: 3,
        allergyFlag: true,
        allergyDescription: "  Peanut allergy  ",
        dietaryRequirements: [
          { allergies: true, description: "  Vegetarian  " },
        ],
      }),
    ).resolves.toEqual({
      id: 21,
      hikerId: 7,
      slotId: 11,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: true,
      allergyDescription: "Peanut allergy",
      dietaryRequirements: [
        { allergies: true, description: "Vegetarian" },
      ],
      slot: targetSlot,
      tables: [{ id: 5, tableNumber: 2, seats: 4, allocatedSeats: 3 }],
    });

    expect(booking.update).toHaveBeenCalledWith(
      {
        slotId: 11,
        numberOfPeople: 3,
        allergyFlag: true,
        allergyDescription: "Peanut allergy",
        dietaryRequirements: [
          { allergies: true, description: "Vegetarian" },
        ],
      },
      { transaction: expect.anything() },
    );
    expect(findFreeTables).toHaveBeenCalledWith(
      11,
      expect.objectContaining({ excludeBookingId: 21 }),
    );
    expect(destroyBookingTables).toHaveBeenCalledWith(
      expect.objectContaining({ where: { bookingId: 21 } }),
    );
    expect(bulkCreate).toHaveBeenCalledWith(
      [{ bookingId: 21, tableId: 5, allocatedSeats: 3 }],
      expect.objectContaining({ validate: true }),
    );
  });
});

describe("getStaffBookingsForSlot", () => {
  const openSlot = { id: 10, date: "2099-01-01", status: "OPEN" };

  it.each([0, -1, 1.5, "not-an-id"])(
    "rejects an invalid slotId (%#)",
    async (slotId) => {
      await expectBookingError(
        getStaffBookingsForSlot({ slotId, date: "2099-01-01" }),
        400,
        "slotId must be a positive integer",
      );

      expect(findByPkSlot).not.toHaveBeenCalled();
    },
  );

  it.each(["", "not-a-date", "2099-13-40", undefined, null])(
    "rejects an invalid date (%#)",
    async (date) => {
      await expectBookingError(
        getStaffBookingsForSlot({ slotId: 10, date }),
        400,
        "A valid date in YYYY-MM-DD format is required",
      );

      expect(findByPkSlot).not.toHaveBeenCalled();
    },
  );

  it("rejects when the slot does not exist", async () => {
    findByPkSlot.mockResolvedValue(null);

    await expectBookingError(
      getStaffBookingsForSlot({ slotId: 10, date: "2099-01-01" }),
      404,
      "Slot not found",
    );

    expect(findAllBooking).not.toHaveBeenCalled();
  });

  it("rejects when the slot's date does not match the requested date", async () => {
    findByPkSlot.mockResolvedValue(openSlot);

    await expectBookingError(
      getStaffBookingsForSlot({ slotId: 10, date: "2099-02-02" }),
      404,
      "Slot not found",
    );

    expect(findAllBooking).not.toHaveBeenCalled();
  });

  it("lists only active bookings of the slot, mapped with hiker, tables and requirements", async () => {
    findByPkSlot.mockResolvedValue(openSlot);
    findAllBooking.mockResolvedValue([
      {
        toJSON: () => ({
          id: 30,
          numberOfPeople: 3,
          allergyFlag: true,
          allergyDescription: "Peanuts",
          dietaryRequirements: [
            { allergies: true, description: "Peanuts" },
            { allergies: false, description: "Vegetarian" },
          ],
          hiker: {
            id: 1,
            firstName: "Ada",
            lastName: "Lovelace",
            email: "ada@example.com",
            phone: "123",
          },
          tables: [
            {
              id: 4,
              tableNumber: 4,
              seats: 4,
              BookingTable: { allocatedSeats: 2 },
            },
          ],
        }),
      },
    ]);

    await expect(
      getStaffBookingsForSlot({ slotId: 10, date: "2099-01-01" }),
    ).resolves.toEqual([
      {
        id: 30,
        numberOfPeople: 3,
        allergyFlag: true,
        allergyDescription: "Peanuts",
        dietaryRequirements: [
          { allergies: true, description: "Peanuts" },
          { allergies: false, description: "Vegetarian" },
        ],
        hiker: {
          id: 1,
          firstName: "Ada",
          lastName: "Lovelace",
          email: "ada@example.com",
          phone: "123",
        },
        tables: [{ id: 4, tableNumber: 4, seats: 4, allocatedSeats: 2 }],
      },
    ]);

    const query = findAllBooking.mock.calls[0][0];
    expect(query.where).toEqual({
      slotId: 10,
      status: { [Op.in]: ["PENDING", "CONFIRMED"] },
    });
  });
});

describe("modifyBookingByStaff", () => {
  const futureSlotForStaffModify = {
    id: 10,
    date: "2099-01-01",
    startTime: "20:00:00",
    status: "OPEN",
    totalCapacity: 10,
  };

  function activeBooking(overrides = {}) {
    return {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 2,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      update: vi.fn(),
      ...overrides,
    };
  }

  it("rejects an invalid booking ID", async () => {
    await expectBookingError(
      modifyBookingByStaff({ bookingId: 0 }),
      400,
      "Invalid booking ID",
    );
    expect(findByPkBooking).not.toHaveBeenCalled();
  });

  it("rejects when the booking does not exist", async () => {
    findByPkBooking.mockResolvedValue(null);

    await expectBookingError(
      modifyBookingByStaff({ bookingId: 21 }),
      404,
      "Booking not found",
    );
  });

  it("rejects when the booking is not active", async () => {
    findByPkBooking.mockResolvedValue(activeBooking({ status: "CANCELLED" }));

    await expectBookingError(
      modifyBookingByStaff({ bookingId: 21 }),
      409,
      "Booking is not active",
    );
  });

  it("rejects when the booking's slot no longer exists", async () => {
    findByPkBooking.mockResolvedValue(activeBooking());
    findByPkSlot.mockResolvedValue(null);

    await expectBookingError(
      modifyBookingByStaff({ bookingId: 21 }),
      404,
      "Slot not found",
    );
  });

  it.each([
    { slot: { ...futureSlotForStaffModify, date: "2030-06-10", startTime: "12:00:00" }, label: "the slot has already started" },
    { slot: { ...futureSlotForStaffModify, date: "not-a-date" }, label: "the slot date is invalid" },
  ])("rejects modifications when $label", async ({ slot }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-10T12:00:00"));

    try {
      findByPkBooking.mockResolvedValue(activeBooking());
      findByPkSlot.mockResolvedValue(slot);

      await expectBookingError(
        modifyBookingByStaff({ bookingId: 21 }),
        409,
        "Slot has already started",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates allergy and dietary fields without touching the table allocation when the party size is unchanged", async () => {
    const booking = activeBooking();
    const updatedBooking = {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 2,
      status: "CONFIRMED",
      allergyFlag: true,
      allergyDescription: "Peanut allergy",
      dietaryRequirements: [{ allergies: false, description: "Vegetarian" }],
      slot: futureSlotForStaffModify,
      tables: [],
    };

    findByPkBooking
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(updatedBooking);
    findByPkSlot.mockResolvedValue(futureSlotForStaffModify);

    await expect(
      modifyBookingByStaff({
        bookingId: 21,
        allergyFlag: true,
        allergyDescription: "  Peanut allergy  ",
        dietaryRequirements: [{ allergies: false, description: "  Vegetarian  " }],
      }),
    ).resolves.toEqual({
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 2,
      status: "CONFIRMED",
      allergyFlag: true,
      allergyDescription: "Peanut allergy",
      dietaryRequirements: [{ allergies: false, description: "Vegetarian" }],
      slot: futureSlotForStaffModify,
      tables: [],
    });

    expect(findFreeTables).not.toHaveBeenCalled();
    expect(booking.update).toHaveBeenCalledWith(
      {
        numberOfPeople: 2,
        allergyFlag: true,
        allergyDescription: "Peanut allergy",
        dietaryRequirements: [{ allergies: false, description: "Vegetarian" }],
        modifiedByStaffAt: expect.any(Date),
      },
      { transaction: expect.anything() },
    );
  });

  it("re-allocates tables when the party size changes, excluding the booking's own seats", async () => {
    const booking = activeBooking();
    const table = { id: 5, tableNumber: 2, seats: 4 };
    const allocatedTable = { ...table, allocatedSeats: 3 };
    const updatedBooking = {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      slot: futureSlotForStaffModify,
      tables: [{ ...table, BookingTable: { allocatedSeats: 3 } }],
    };

    findByPkBooking
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(updatedBooking);
    findByPkSlot.mockResolvedValue(futureSlotForStaffModify);
    sum.mockResolvedValue(4);
    findFreeTables.mockResolvedValue([table]);
    splitParty.mockReturnValue([allocatedTable]);

    await expect(
      modifyBookingByStaff({ bookingId: 21, numberOfPeople: 3 }),
    ).resolves.toEqual({
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      slot: futureSlotForStaffModify,
      tables: [{ id: 5, tableNumber: 2, seats: 4, allocatedSeats: 3 }],
    });

    expect(findFreeTables).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ excludeBookingId: 21 }),
    );
    expect(destroyBookingTables).toHaveBeenCalledWith(
      expect.objectContaining({ where: { bookingId: 21 } }),
    );
    expect(bulkCreate).toHaveBeenCalledWith(
      [{ bookingId: 21, tableId: 5, allocatedSeats: 3 }],
      expect.objectContaining({ validate: true }),
    );
  });

  it("rejects when the slot has no remaining capacity for the larger party", async () => {
    findByPkBooking.mockResolvedValue(activeBooking());
    findByPkSlot.mockResolvedValue(futureSlotForStaffModify);
    sum.mockResolvedValue(futureSlotForStaffModify.totalCapacity);

    await expectBookingError(
      modifyBookingByStaff({ bookingId: 21, numberOfPeople: 3 }),
      409,
      "Insufficient slot capacity",
    );

    expect(findFreeTables).not.toHaveBeenCalled();
  });

  it("rejects an invalid party size", async () => {
    findByPkBooking.mockResolvedValue(activeBooking());
    findByPkSlot.mockResolvedValue(futureSlotForStaffModify);

    await expectBookingError(
      modifyBookingByStaff({ bookingId: 21, numberOfPeople: 0 }),
      400,
      "Invalid party size",
    );
  });
});

describe("reassignBookingTables", () => {
  function activeBookingForReassign(overrides = {}) {
    return {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 3,
      status: "CONFIRMED",
      update: vi.fn(),
      ...overrides,
    };
  }

  const slotWithTables = {
    id: 10,
    tables: [
      { id: 1, tableNumber: 1, seats: 4 },
      { id: 2, tableNumber: 2, seats: 2 },
    ],
  };

  it("rejects an invalid booking ID", async () => {
    await expectBookingError(
      reassignBookingTables({ bookingId: 0, tables: [{ tableId: 1, allocatedSeats: 3 }] }),
      400,
      "Invalid booking ID",
    );
    expect(findByPkBooking).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "At least one table must be assigned"],
    [[], "At least one table must be assigned"],
    [["not-an-object"], "Each table assignment must be an object"],
    [[{ tableId: 0, allocatedSeats: 2 }], "Invalid table ID"],
    [[{ tableId: 1, allocatedSeats: 0 }], "allocatedSeats must be a positive integer"],
    [
      [
        { tableId: 1, allocatedSeats: 1 },
        { tableId: 1, allocatedSeats: 1 },
      ],
      "Duplicate table in the allocation",
    ],
  ])("rejects an invalid tables payload (%#)", async (tables, message) => {
    await expectBookingError(
      reassignBookingTables({ bookingId: 21, tables }),
      400,
      message,
    );
    expect(findByPkBooking).not.toHaveBeenCalled();
  });

  it("rejects when the booking does not exist", async () => {
    findByPkBooking.mockResolvedValue(null);

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 3 }],
      }),
      404,
      "Booking not found",
    );
  });

  it("rejects when the booking is not active", async () => {
    findByPkBooking.mockResolvedValue(
      activeBookingForReassign({ status: "CANCELLED" }),
    );

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 3 }],
      }),
      409,
      "Booking is not active",
    );
  });

  it("rejects when the allocated seats do not add up to the party size", async () => {
    findByPkBooking.mockResolvedValue(activeBookingForReassign());

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 2 }],
      }),
      400,
      "Allocated seats must add up to the party size",
    );
    expect(findByPkSlot).not.toHaveBeenCalled();
  });

  it("rejects when the booking's slot no longer exists", async () => {
    findByPkBooking.mockResolvedValue(activeBookingForReassign());
    findByPkSlot.mockResolvedValue(null);

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 3 }],
      }),
      404,
      "Slot not found",
    );
  });

  it("rejects a table that does not belong to the slot", async () => {
    findByPkBooking.mockResolvedValue(activeBookingForReassign());
    findByPkSlot.mockResolvedValue(slotWithTables);

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 99, allocatedSeats: 3 }],
      }),
      400,
      "Table 99 does not belong to this slot",
    );
    expect(findFreeTables).not.toHaveBeenCalled();
  });

  it("rejects a table without enough free seats", async () => {
    findByPkBooking.mockResolvedValue(activeBookingForReassign());
    findByPkSlot.mockResolvedValue(slotWithTables);
    findFreeTables.mockResolvedValue([{ id: 1, seats: 2 }]);

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 3 }],
      }),
      409,
      "Not enough free seats on table 1",
    );
    expect(destroyBookingTables).not.toHaveBeenCalled();
  });

  it("treats a table missing from findFreeTables as having zero free seats", async () => {
    findByPkBooking.mockResolvedValue(activeBookingForReassign());
    findByPkSlot.mockResolvedValue(slotWithTables);
    findFreeTables.mockResolvedValue([]);

    await expectBookingError(
      reassignBookingTables({
        bookingId: 21,
        tables: [{ tableId: 1, allocatedSeats: 3 }],
      }),
      409,
      "Not enough free seats on table 1",
    );
  });

  it("saves the manual allocation and returns the updated booking", async () => {
    const booking = activeBookingForReassign();
    const updatedBooking = {
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      slot: { id: 10 },
      tables: [
        { id: 1, tableNumber: 1, seats: 4, BookingTable: { allocatedSeats: 2 } },
        { id: 2, tableNumber: 2, seats: 2, BookingTable: { allocatedSeats: 1 } },
      ],
    };

    findByPkBooking
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(updatedBooking);
    findByPkSlot.mockResolvedValue(slotWithTables);
    findFreeTables.mockResolvedValue([
      { id: 1, seats: 4 },
      { id: 2, seats: 2 },
    ]);

    await expect(
      reassignBookingTables({
        bookingId: 21,
        tables: [
          { tableId: 1, allocatedSeats: 2 },
          { tableId: 2, allocatedSeats: 1 },
        ],
      }),
    ).resolves.toEqual({
      id: 21,
      hikerId: 7,
      slotId: 10,
      numberOfPeople: 3,
      status: "CONFIRMED",
      allergyFlag: false,
      allergyDescription: null,
      dietaryRequirements: [],
      slot: { id: 10 },
      tables: [
        { id: 1, tableNumber: 1, seats: 4, allocatedSeats: 2 },
        { id: 2, tableNumber: 2, seats: 2, allocatedSeats: 1 },
      ],
    });

    expect(findFreeTables).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ excludeBookingId: 21 }),
    );
    expect(destroyBookingTables).toHaveBeenCalledWith(
      expect.objectContaining({ where: { bookingId: 21 } }),
    );
    expect(bulkCreate).toHaveBeenCalledWith(
      [
        { bookingId: 21, tableId: 1, allocatedSeats: 2 },
        { bookingId: 21, tableId: 2, allocatedSeats: 1 },
      ],
      expect.objectContaining({ validate: true }),
    );
    expect(booking.update).toHaveBeenCalledWith(
      { modifiedByStaffAt: expect.any(Date) },
      { transaction: expect.anything() },
    );
  });
});