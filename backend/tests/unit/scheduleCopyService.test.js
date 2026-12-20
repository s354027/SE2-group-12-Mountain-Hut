import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op, Transaction } from "sequelize";

const {
    transaction,
    findAllSlots,
    createSlot,
    updateSlot,
    destroySlots,
    bulkCreateSlotTables,
    destroySlotTables,
    countBookings,
    findAllBookings,
    destroyMenus,
    findAllMenus,
    bulkCreateMenus
} = vi.hoisted(() => ({
    transaction: vi.fn(),
    findAllSlots: vi.fn(),
    createSlot: vi.fn(),
    updateSlot: vi.fn(),
    destroySlots: vi.fn(),
    bulkCreateSlotTables: vi.fn(),
    destroySlotTables: vi.fn(),
    countBookings: vi.fn(),
    findAllBookings: vi.fn(),
    destroyMenus: vi.fn(),
    findAllMenus: vi.fn(),
    bulkCreateMenus: vi.fn()
}));
vi.mock("../../src/db/index.js", () => ({
    sequelize: { transaction },
    models: {
        Slot: {
            findAll: findAllSlots,
            create: createSlot,
            update: updateSlot,
            destroy: destroySlots
        },
        DiningTable: {},
        SlotTable: {
            bulkCreate: bulkCreateSlotTables,
            destroy: destroySlotTables
        },
        Booking: {
            count: countBookings,
            findAll: findAllBookings
        },
        Menu: {
            destroy: destroyMenus,
            findAll: findAllMenus,
            bulkCreate: bulkCreateMenus
        }
    }
}));


import {
    addDays,
    validateWeekStart,
    getWeekRange,
    copyWeekSchedule,
} from "../../src/services/scheduleCopyService.js";

describe("addDays", () => {

    it("adds the specified number of days to a date", () => {
        expect(addDays("2030-07-03", 7)).toBe("2030-07-10");
    });

    it("handles month transitions", () => {
        expect(addDays("2030-07-28", 7)).toBe("2030-08-04");
    });

    it("handles year transitions", () => {
        expect(addDays("2030-12-30", 7)).toBe("2031-01-06");
    });

    it("handles leap years", () => {
        expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    });

    it("supports negative day offsets", () => {
        expect(addDays("2030-07-10", -7)).toBe("2030-07-03");
    });

    it("rejects invalid dates", () => {
        expect(() => addDays("2030-02-30", 7)).toThrow("Invalid date: 2030-02-30");
    });

});

describe("validateWeekStart", () => {

    // Accepts a valid Monday.
    it("accepts a valid week start", () => {
        expect(validateWeekStart("2030-07-01")).toBe("2030-07-01");
    });

    // Rejects dates that are not Mondays.
    it("rejects a date that is not a Monday", () => {
        expect(() => validateWeekStart("2030-07-02")).toThrow("weekStart must be a Monday");
    });

    // Rejects an incorrect date format.
    it("rejects an invalid date format", () => {
        expect(() => validateWeekStart("01/07/2030")).toThrow("weekStart must be a valid date in YYYY-MM-DD format");
    });

    // Rejects nonexistent calendar dates.
    it("rejects a nonexistent date", () => {
        expect(() => validateWeekStart("2030-02-30")).toThrow("weekStart must be a valid date in YYYY-MM-DD format");
    });

    // Rejects missing dates.
    it("rejects an undefined date", () => {
        expect(() => validateWeekStart(undefined)).toThrow("weekStart must be a valid date in YYYY-MM-DD format");
    });

    // Uses the specified field name in error messages.
    it("includes the custom field name in the error message", () => {
        expect(() => validateWeekStart("2030-07-02", "sourceWeekStart")).toThrow("sourceWeekStart must be a Monday");
    });

});

describe("getWeekRange", () => {

    // Returns the inclusive Monday-Sunday range.
    it("returns the correct week range", () => {
        expect(getWeekRange("2030-07-01")).toEqual({
            start: "2030-07-01",
            end: "2030-07-07"
        });
    });

    // Handles weeks spanning two different months.
    it("handles weeks spanning two months", () => {
        expect(getWeekRange("2030-07-29")).toEqual({
            start: "2030-07-29",
            end: "2030-08-04"
        });
    });

    // Handles weeks spanning two different years.
    it("handles weeks spanning two years", () => {
        expect(getWeekRange("2030-12-30")).toEqual({
            start: "2030-12-30",
            end: "2031-01-05"
        });
    });

    // Propagates errors caused by invalid dates.
    it("rejects an invalid week start date", () => {
        expect(() => getWeekRange("2030-02-30")).toThrow("Invalid date: 2030-02-30");
    });

});

describe("copyWeekSchedule - input validation", () => {

    const validInput = {
        sourceWeekStart: "2030-07-01",
        targetWeekStarts: ["2030-07-08"]
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Rejects an invalid source week.
    it("rejects an invalid source week", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            sourceWeekStart: "2030-07-02"
        })).rejects.toMatchObject({
            status: 400,
            message: "sourceWeekStart must be a Monday"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

    // Rejects an empty target weeks array.
    it("rejects an empty target weeks array", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            targetWeekStarts: []
        })).rejects.toMatchObject({
            status: 400,
            message: "targetWeekStarts must be a non-empty array of dates"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

    // Rejects target weeks provided as a non-array value.
    it("rejects target weeks that are not an array", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            targetWeekStarts: "2030-07-08"
        })).rejects.toMatchObject({
            status: 400,
            message: "targetWeekStarts must be a non-empty array of dates"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

    // Rejects an invalid target week.
    it("rejects an invalid target week", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            targetWeekStarts: ["2030-07-08", "2030-07-09"]
        })).rejects.toMatchObject({
            status: 400,
            message: "targetWeekStarts must be a Monday"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

    // Rejects duplicate target weeks.
    it("rejects duplicate target weeks", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            targetWeekStarts: ["2030-07-08", "2030-07-08"]
        })).rejects.toMatchObject({
            status: 400,
            message: "targetWeekStarts must not contain duplicates"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

    // Prevents replacing the source week itself.
    it("rejects the source week as a target week", async () => {
        await expect(copyWeekSchedule({
            ...validInput,
            targetWeekStarts: ["2030-07-01"]
        })).rejects.toMatchObject({
            status: 400,
            message: "The source week cannot be a target week"
        });

        expect(transaction).not.toHaveBeenCalled();
    });

});

describe("copyWeekSchedule - schedule copying", () => {

    const validInput = {
        sourceWeekStart: "2030-07-01",
        targetWeekStarts: ["2030-07-08"]
    };

    const mockTransaction = {};

    const sourceSlot = {
        id: 1,
        date: "2030-07-03",
        startTime: "12:00:00",
        duration: 90,
        meal: "LUNCH",
        totalCapacity: 10,
        status: "OPEN",
        tables: [
            { id: 1 },
            { id: 2 }
        ]
    };

    beforeEach(() => {
        vi.resetAllMocks();

        transaction.mockImplementation(
            (_options, callback) => callback(mockTransaction)
        );
    });

    
    it("rejects a source week without slots", async () => {
        findAllSlots.mockResolvedValueOnce([]);

        await expect(copyWeekSchedule(validInput))
            .rejects.toMatchObject({
                status: 400,
                message: "Source week has no slots to copy"
            });

        expect(findAllSlots).toHaveBeenCalledTimes(1);

        expect(createSlot).not.toHaveBeenCalled();
        expect(destroySlots).not.toHaveBeenCalled();
    });

    it("copies a slot and its tables to a target week", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([]);

        createSlot.mockImplementation(async (data) => ({
            id: 20,
            ...data
        }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        expect(transaction).toHaveBeenCalledWith(
            { type: Transaction.TYPES.IMMEDIATE },
            expect.any(Function)
        );

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(createSlot).toHaveBeenCalledWith({
            date: "2030-07-10",
            startTime: "12:00:00",
            duration: 90,
            meal: "LUNCH",
            totalCapacity: 10,
            status: "OPEN"
        }, {
            transaction: mockTransaction
        });

        expect(bulkCreateSlotTables).toHaveBeenCalledWith([
            { slotId: 20, tableId: 1 },
            { slotId: 20, tableId: 2 }
        ], {
            transaction: mockTransaction
        });

        expect(result).toEqual({
            sourceWeekStart: "2030-07-01",
            weeks: [{
                weekStart: "2030-07-08",
                replacedSlots: 0,
                createdSlots: [{
                    id: 20,
                    date: "2030-07-10",
                    startTime: "12:00:00",
                    duration: 90,
                    meal: "LUNCH",
                    totalCapacity: 10,
                    status: "OPEN",
                    tableIds: [1, 2],
                    menuCount: 0
                }],
                copiedMenus: 0
            }]
        });

        // MH-154: without copyMenus the menus are neither read nor created
        expect(findAllMenus).not.toHaveBeenCalled();
        expect(bulkCreateMenus).not.toHaveBeenCalled();
    });

    // Copies all slots while preserving their individual properties.
    it("copies multiple slots from the source week", async () => {
        const secondSlot = {
            id: 2,
            date: "2030-07-07",
            startTime: "19:00:00",
            duration: 120,
            meal: "DINNER",
            totalCapacity: 6,
            status: "CLOSED",
            tables: [{ id: 3 }]
        };

        findAllSlots
            .mockResolvedValueOnce([sourceSlot, secondSlot])
            .mockResolvedValueOnce([]);

        createSlot
            .mockImplementationOnce(async data => ({
                id: 20,
                ...data
            }))
            .mockImplementationOnce(async data => ({
                id: 21,
                ...data
            }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        expect(createSlot).toHaveBeenCalledTimes(2);

        expect(createSlot).toHaveBeenNthCalledWith(1, {
            date: "2030-07-10",
            startTime: "12:00:00",
            duration: 90,
            meal: "LUNCH",
            totalCapacity: 10,
            status: "OPEN"
        }, {
            transaction: mockTransaction
        });

        expect(createSlot).toHaveBeenNthCalledWith(2, {
            date: "2030-07-14",
            startTime: "19:00:00",
            duration: 120,
            meal: "DINNER",
            totalCapacity: 6,
            status: "CLOSED"
        }, {
            transaction: mockTransaction
        });

        expect(bulkCreateSlotTables).toHaveBeenCalledTimes(2);

        expect(bulkCreateSlotTables).toHaveBeenNthCalledWith(1, [
            { slotId: 20, tableId: 1 },
            { slotId: 20, tableId: 2 }
        ], {
            transaction: mockTransaction
        });

        expect(bulkCreateSlotTables).toHaveBeenNthCalledWith(2, [
            { slotId: 21, tableId: 3 }
        ], {
            transaction: mockTransaction
        });

        expect(result.weeks).toHaveLength(1);
        expect(result.weeks[0].createdSlots).toHaveLength(2);
    });

    // Replaces existing target slots when they have no bookings.
    it("replaces existing slots without bookings", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([{ id: 30 }, { id: 31 }]);

        countBookings.mockResolvedValue(0);
        findAllBookings.mockResolvedValue([]);

        destroyMenus.mockResolvedValue(2);
        destroySlotTables.mockResolvedValue(2);
        destroySlots.mockResolvedValue(2);

        createSlot.mockImplementation(async data => ({
            id: 20,
            ...data
        }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        // Checks for active bookings.
        expect(countBookings).toHaveBeenCalledWith({
            where: {
                slotId: { [Op.in]: [30, 31] },
                status: { [Op.in]: ["PENDING", "CONFIRMED"] }
            },
            transaction: mockTransaction
        });

        // Removes menus associated with the old slots.
        expect(destroyMenus).toHaveBeenCalledWith({
            where: {
                slotId: { [Op.in]: [30, 31] }
            },
            transaction: mockTransaction
        });

        // Removes old slot-table associations.
        expect(destroySlotTables).toHaveBeenCalledWith({
            where: {
                slotId: { [Op.in]: [30, 31] }
            },
            transaction: mockTransaction
        });

        // Deletes the old slots.
        expect(destroySlots).toHaveBeenCalledWith({
            where: {
                id: { [Op.in]: [30, 31] }
            },
            transaction: mockTransaction
        });

        // No slots need to be archived.
        expect(updateSlot).not.toHaveBeenCalled();

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(result.weeks[0].replacedSlots).toBe(2);
        expect(result.weeks[0].createdSlots).toHaveLength(1);
    });

    // Copies the source schedule to multiple target weeks.
    it("copies the schedule to multiple target weeks", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);

        createSlot
            .mockImplementationOnce(async data => ({
                id: 20,
                ...data
            }))
            .mockImplementationOnce(async data => ({
                id: 21,
                ...data
            }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: [
                "2030-07-15",
                "2030-07-08"
            ]
        });

        expect(transaction).toHaveBeenCalledTimes(1);
        expect(findAllSlots).toHaveBeenCalledTimes(3);
        expect(createSlot).toHaveBeenCalledTimes(2);

        expect(createSlot).toHaveBeenNthCalledWith(1,
            expect.objectContaining({
                date: "2030-07-10"
            }),
            { transaction: mockTransaction }
        );

        expect(createSlot).toHaveBeenNthCalledWith(2,
            expect.objectContaining({
                date: "2030-07-17"
            }),
            { transaction: mockTransaction }
        );

        expect(bulkCreateSlotTables).toHaveBeenNthCalledWith(1, [
            { slotId: 20, tableId: 1 },
            { slotId: 20, tableId: 2 }
        ], {
            transaction: mockTransaction
        });

        expect(bulkCreateSlotTables).toHaveBeenNthCalledWith(2, [
            { slotId: 21, tableId: 1 },
            { slotId: 21, tableId: 2 }
        ], {
            transaction: mockTransaction
        });

        expect(result.weeks).toHaveLength(2);

        expect(result.weeks.map(week => week.weekStart))
            .toEqual(["2030-07-08", "2030-07-15"]);

        expect(result.weeks[0].createdSlots).toHaveLength(1);
        expect(result.weeks[1].createdSlots).toHaveLength(1);
    });

    // Archives slots referenced by cancelled bookings and deletes the others.
    it("archives slots with cancelled bookings instead of deleting them", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([
                { id: 30 },
                { id: 31 },
                { id: 32 }
            ]);

        countBookings.mockResolvedValue(0);

        findAllBookings.mockResolvedValue([
            { slotId: 30 },
            { slotId: 30 },
            { slotId: 32 }
        ]);

        destroyMenus.mockResolvedValue(3);
        destroySlotTables.mockResolvedValue(3);
        updateSlot.mockResolvedValue([2]);
        destroySlots.mockResolvedValue(1);

        createSlot.mockImplementation(async data => ({
            id: 20,
            ...data
        }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        // Retrieves slots referenced by remaining bookings.
        expect(findAllBookings).toHaveBeenCalledWith({
            where: {
                slotId: { [Op.in]: [30, 31, 32] }
            },
            attributes: ["slotId"],
            transaction: mockTransaction
        });

        // Archives slots with cancelled bookings.
        expect(updateSlot).toHaveBeenCalledWith(
            { status: "ARCHIVED" },
            {
                where: {
                    id: { [Op.in]: [30, 32] }
                },
                transaction: mockTransaction
            }
        );

        // Deletes only slots without bookings.
        expect(destroySlots).toHaveBeenCalledWith({
            where: {
                id: { [Op.in]: [31] }
            },
            transaction: mockTransaction
        });

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(result.weeks[0].replacedSlots).toBe(3);
        expect(result.weeks[0].createdSlots).toHaveLength(1);
    });

    // Rejects replacement of a target week containing active bookings.
    it("rejects a target week with active bookings", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([{ id: 30 }]);

        countBookings.mockResolvedValue(1);

        await expect(copyWeekSchedule(validInput))
            .rejects.toMatchObject({
                status: 409,
                message: "Target week starting 2030-07-08 has active bookings and cannot be replaced"
            });

        expect(countBookings).toHaveBeenCalledWith({
            where: {
                slotId: { [Op.in]: [30] },
                status: { [Op.in]: ["PENDING", "CONFIRMED"] }
            },
            transaction: mockTransaction
        });

        // No data should be modified.
        expect(destroyMenus).not.toHaveBeenCalled();
        expect(destroySlotTables).not.toHaveBeenCalled();
        expect(destroySlots).not.toHaveBeenCalled();
        expect(updateSlot).not.toHaveBeenCalled();
        expect(createSlot).not.toHaveBeenCalled();
        expect(bulkCreateSlotTables).not.toHaveBeenCalled();
    });

    // Validates all target weeks before performing any modification.
    it("rejects all copies if one target week has active bookings", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([{ id: 30 }])
            .mockResolvedValueOnce([{ id: 31 }]);

        countBookings
            .mockResolvedValueOnce(0)
            .mockResolvedValueOnce(1);

        await expect(copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: [
                "2030-07-08",
                "2030-07-15"
            ]
        })).rejects.toMatchObject({
            status: 409,
            message: "Target week starting 2030-07-15 has active bookings and cannot be replaced"
        });

        expect(findAllSlots).toHaveBeenCalledTimes(3);
        expect(countBookings).toHaveBeenCalledTimes(2);

        // No target week should be modified.
        expect(destroyMenus).not.toHaveBeenCalled();
        expect(destroySlotTables).not.toHaveBeenCalled();
        expect(destroySlots).not.toHaveBeenCalled();
        expect(updateSlot).not.toHaveBeenCalled();
        expect(createSlot).not.toHaveBeenCalled();
        expect(bulkCreateSlotTables).not.toHaveBeenCalled();
    });

    // Retries the transaction when SQLite is temporarily busy.
    it("retries the transaction when SQLite is busy", async () => {
        const busyError = new Error("database is locked");

        busyError.original = {
            code: "SQLITE_BUSY"
        };

        transaction.mockRejectedValueOnce(busyError);

        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([]);

        createSlot.mockImplementation(async data => ({
            id: 20,
            ...data
        }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        expect(transaction).toHaveBeenCalledTimes(2);

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(result.weeks).toHaveLength(1);
        expect(result.weeks[0].createdSlots).toHaveLength(1);
    });

    // Does not retry transactions that fail for reasons other than SQLITE_BUSY.
    it("does not retry non-SQLite-busy errors", async () => {
        const error = new Error("Unexpected database error");

        transaction.mockRejectedValueOnce(error);

        await expect(copyWeekSchedule(validInput))
            .rejects.toBe(error);

        expect(transaction).toHaveBeenCalledTimes(1);

        expect(findAllSlots).not.toHaveBeenCalled();
        expect(createSlot).not.toHaveBeenCalled();
    });


    // Returns a 503 error when all SQLite busy retries are exhausted.
    it("returns 503 after exhausting all busy retries", async () => {
        const busyError = new Error("database is locked");

        busyError.original = {
            code: "SQLITE_BUSY"
        };

        transaction.mockRejectedValue(busyError);

        await expect(copyWeekSchedule(validInput))
            .rejects.toMatchObject({
                status: 503,
                message: "Schedule service temporarily busy"
            });

        expect(transaction).toHaveBeenCalledTimes(5);

        expect(findAllSlots).not.toHaveBeenCalled();
        expect(createSlot).not.toHaveBeenCalled();
    });

    // Archives all target slots when every slot has cancelled bookings.
    it("archives all target slots without deleting any", async () => {
        findAllSlots
            .mockResolvedValueOnce([sourceSlot])
            .mockResolvedValueOnce([{ id: 30 }, { id: 31 }]);

        countBookings.mockResolvedValue(0);

        findAllBookings.mockResolvedValue([
            { slotId: 30 },
            { slotId: 31 }
        ]);

        updateSlot.mockResolvedValue([2]);

        createSlot.mockImplementation(async data => ({
            id: 20,
            ...data
        }));

        bulkCreateSlotTables.mockResolvedValue([]);

        const result = await copyWeekSchedule(validInput);

        expect(updateSlot).toHaveBeenCalledWith(
            { status: "ARCHIVED" },
            {
                where: {
                    id: { [Op.in]: [30, 31] }
                },
                transaction: mockTransaction
            }
        );

        expect(destroySlots).not.toHaveBeenCalled();

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(result.weeks[0].replacedSlots).toBe(2);
    });

    // Copies a slot even when its tables are undefined.
    it("copies a slot without table associations", async () => {
        const slotWithoutTables = {
            ...sourceSlot,
            tables: undefined
        };

        findAllSlots
            .mockResolvedValueOnce([slotWithoutTables])
            .mockResolvedValueOnce([]);

        createSlot.mockImplementation(async data => ({
            id: 20,
            ...data
        }));

        const result = await copyWeekSchedule(validInput);

        expect(createSlot).toHaveBeenCalledTimes(1);

        expect(bulkCreateSlotTables).not.toHaveBeenCalled();

        expect(result.weeks[0].createdSlots).toHaveLength(1);

        expect(result.weeks[0].createdSlots[0].tableIds)
            .toEqual([]);
    });
});

describe("copyWeekSchedule - menus (MH-154)", () => {

    const mockTransaction = {};
    const EMPLOYEE_ID = 7;

    const lunch = {
        id: 1, date: "2030-07-03", startTime: "12:00:00", duration: 90,
        meal: "LUNCH", totalCapacity: 10, status: "OPEN", tables: [{ id: 1 }]
    };
    const dinner = {
        id: 2, date: "2030-07-03", startTime: "19:00:00", duration: 90,
        meal: "DINNER", totalCapacity: 8, status: "OPEN", tables: []
    };

    let nextSlotId;

    beforeEach(() => {
        vi.resetAllMocks();
        transaction.mockImplementation((_options, callback) => callback(mockTransaction));
        nextSlotId = 100;
        createSlot.mockImplementation(async (data) => ({ id: nextSlotId++, ...data }));
    });

    it("rejects a non-boolean copyMenus", async () => {
        await expect(copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: "true",
            managerId: EMPLOYEE_ID
        })).rejects.toMatchObject({ status: 400, message: "copyMenus must be a boolean" });

        expect(transaction).not.toHaveBeenCalled();
    });

    it("requires a valid managerId when copying menus", async () => {
        await expect(copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: true
        })).rejects.toMatchObject({ status: 400 });

        expect(transaction).not.toHaveBeenCalled();
    });

    it("copies each slot's menus as independent copies owned by the employee", async () => {
        findAllSlots
            .mockResolvedValueOnce([lunch, dinner])
            .mockResolvedValueOnce([]);
        findAllMenus.mockResolvedValue([
            { id: 11, slotId: 1, managerId: 3, description: "**Polenta**", price: "15.00" },
            { id: 12, slotId: 1, managerId: 3, description: "Kids menu", price: null }
        ]);

        const result = await copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: true,
            managerId: EMPLOYEE_ID
        });

        expect(findAllMenus).toHaveBeenCalledTimes(1);
        expect(findAllMenus).toHaveBeenCalledWith({
            where: { slotId: { [Op.in]: [1, 2] } },
            order: [["id", "ASC"]],
            transaction: mockTransaction
        });

        // Only the lunch slot has menus: one bulkCreate, on the new slot id
        expect(bulkCreateMenus).toHaveBeenCalledTimes(1);
        expect(bulkCreateMenus).toHaveBeenCalledWith([
            { slotId: 100, managerId: EMPLOYEE_ID, description: "**Polenta**", price: "15.00" },
            { slotId: 100, managerId: EMPLOYEE_ID, description: "Kids menu", price: null }
        ], { transaction: mockTransaction });

        const [week] = result.weeks;
        expect(week.copiedMenus).toBe(2);
        expect(week.createdSlots.map((slot) => slot.menuCount)).toEqual([2, 0]);
    });

    it("copies the menus onto every target week", async () => {
        findAllSlots
            .mockResolvedValueOnce([lunch])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([]);
        findAllMenus.mockResolvedValue([
            { id: 11, slotId: 1, managerId: 3, description: "Polenta", price: null }
        ]);

        const result = await copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-15", "2030-07-08"],
            copyMenus: true,
            managerId: EMPLOYEE_ID
        });

        expect(bulkCreateMenus).toHaveBeenCalledTimes(2);
        expect(bulkCreateMenus.mock.calls.map(([rows]) => rows[0].slotId)).toEqual([100, 101]);
        expect(result.weeks.map((week) => [week.weekStart, week.copiedMenus])).toEqual([
            ["2030-07-08", 1],
            ["2030-07-15", 1]
        ]);
    });

    it("copies no menu when the source week has none", async () => {
        findAllSlots
            .mockResolvedValueOnce([lunch])
            .mockResolvedValueOnce([]);
        findAllMenus.mockResolvedValue([]);

        const result = await copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: true,
            managerId: EMPLOYEE_ID
        });

        expect(bulkCreateMenus).not.toHaveBeenCalled();
        expect(result.weeks[0].copiedMenus).toBe(0);
    });

    it("does not copy menus when a target week has active bookings", async () => {
        findAllSlots
            .mockResolvedValueOnce([lunch])
            .mockResolvedValueOnce([{ id: 50 }]);
        findAllMenus.mockResolvedValue([
            { id: 11, slotId: 1, managerId: 3, description: "Polenta", price: null }
        ]);
        countBookings.mockResolvedValue(1);

        await expect(copyWeekSchedule({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: true,
            managerId: EMPLOYEE_ID
        })).rejects.toMatchObject({ status: 409 });

        expect(createSlot).not.toHaveBeenCalled();
        expect(bulkCreateMenus).not.toHaveBeenCalled();
    });
});
