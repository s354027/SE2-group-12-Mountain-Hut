import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleCopyError } from "../../src/services/scheduleCopyService.js";

const { copyWeekSchedule } = vi.hoisted(() => ({
    copyWeekSchedule: vi.fn()
}));

vi.mock("../../src/db/index.js", () => ({
    sequelize: {},
    models: {}
}));

vi.mock("../../src/services/scheduleCopyService.js", async (importOriginal) => {
    const actual = await importOriginal();

    return {
        ...actual,
        copyWeekSchedule
    };
});

import { copyWeek } from "../../src/controllers/scheduleController.js";

function mockRes() {
    const res = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res;
}

const EMPLOYEE_ID = 7;

function mockReq(body) {
    return { body, session: { user: { id: EMPLOYEE_ID, role: "EMPLOYEE" } } };
}

describe("copyWeek", () => {

    beforeEach(() => {
        vi.resetAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2030, 6, 1, 12, 0, 0));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // Rejects requests without a valid body.
    it("rejects a missing request body", async () => {
        const res = mockRes();

        await copyWeek(mockReq(undefined), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "Invalid request body"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });


    // Rejects a body that is not an object.
    it("rejects a non-object request body", async () => {
        const res = mockRes();

        await copyWeek(mockReq("invalid body"), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "Invalid request body"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects an array as the request body.
    it("rejects an array request body", async () => {
        const res = mockRes();

        await copyWeek(mockReq([]), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "Invalid request body"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects requests without a source week.
    it("rejects a missing source week", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            targetWeekStarts: ["2030-07-08"]
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "sourceWeekStart must be a valid date in YYYY-MM-DD format"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects a source week that does not start on Monday.
    it("rejects a source week that is not a Monday", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-02",
            targetWeekStarts: ["2030-07-08"]
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "sourceWeekStart must be a Monday"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects target weeks provided as a non-array value.
    it("rejects target weeks that are not an array", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: "2030-07-08"
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "targetWeekStarts must be a non-empty array of dates"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects an empty target weeks array.
    it("rejects an empty target weeks array", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: []
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "targetWeekStarts must be a non-empty array of dates"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects an invalid week among multiple target weeks.
    it("rejects an invalid target week", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: [
                "2030-07-08",
                "2030-07-09"
            ]
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "targetWeekStarts must be a Monday"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Rejects target weeks that have already started in the past.
    it("rejects a target week in the past", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-08",
            targetWeekStarts: ["2030-06-24"]
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);

        expect(res.json).toHaveBeenCalledWith({
            error: "Target week starting 2030-06-24 is in the past"
        });

        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    // Allows copying a schedule from a past week.
    it("accepts a source week in the past", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-06-24",
            targetWeekStarts: ["2030-07-08"]
        };

        const result = {
            sourceWeekStart: input.sourceWeekStart,
            weeks: []
        };

        copyWeekSchedule.mockResolvedValue(result);

        await copyWeek(mockReq(input), res);

        expect(copyWeekSchedule).toHaveBeenCalledWith({
            ...input,
            copyMenus: false,
            managerId: EMPLOYEE_ID
        });

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(result);
    });

    // Allows a target week starting on the current date.
    it("accepts a target week starting today", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-06-24",
            targetWeekStarts: ["2030-07-01"]
        };

        const result = {
            sourceWeekStart: input.sourceWeekStart,
            weeks: []
        };

        copyWeekSchedule.mockResolvedValue(result);

        await copyWeek(mockReq(input), res);

        expect(copyWeekSchedule).toHaveBeenCalledWith({
            ...input,
            copyMenus: false,
            managerId: EMPLOYEE_ID
        });

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(result);
    });

    // Returns 409 when the target week has active bookings.
    it("returns 409 when the target week has active bookings", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"]
        };

        const error = new ScheduleCopyError(
            409,
            "Target week starting 2030-07-08 has active bookings and cannot be replaced"
        );

        copyWeekSchedule.mockRejectedValue(error);

        await copyWeek(mockReq(input), res);

        expect(copyWeekSchedule).toHaveBeenCalledWith({
            ...input,
            copyMenus: false,
            managerId: EMPLOYEE_ID
        });

        expect(res.status).toHaveBeenCalledWith(409);

        expect(res.json).toHaveBeenCalledWith({
            error: error.message
        });
    });

    // Returns 503 when all database busy retries are exhausted.
    it("returns 503 when the schedule service is busy", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"]
        };

        copyWeekSchedule.mockRejectedValue(
            new ScheduleCopyError(
                503,
                "Schedule service temporarily busy"
            )
        );

        await copyWeek(mockReq(input), res);

        expect(res.status).toHaveBeenCalledWith(503);

        expect(res.json).toHaveBeenCalledWith({
            error: "Schedule service temporarily busy"
        });
    });

    // Returns a generic 500 response for unexpected errors.
    it("returns 500 for unexpected errors", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"]
        };

        const error = new Error("Unexpected database error");

        const consoleSpy = vi.spyOn(console, "error")
            .mockImplementation(() => {});

        copyWeekSchedule.mockRejectedValue(error);

        await copyWeek(mockReq(input), res);

        expect(res.status).toHaveBeenCalledWith(500);

        expect(res.json).toHaveBeenCalledWith({
            error: "Failed to copy weekly schedule"
        });

        expect(consoleSpy).toHaveBeenCalledWith(
            "Error copying weekly schedule:",
            error
        );
    });
    // MH-154: optional copyMenus flag
    it("rejects a copyMenus value that is not a boolean", async () => {
        const res = mockRes();

        await copyWeek(mockReq({
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: "yes"
        }), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            error: "copyMenus must be a boolean"
        });
        expect(copyWeekSchedule).not.toHaveBeenCalled();
    });

    it("passes copyMenus and the logged-in employee as menu manager", async () => {
        const res = mockRes();

        const input = {
            sourceWeekStart: "2030-07-01",
            targetWeekStarts: ["2030-07-08"],
            copyMenus: true
        };
        const result = { sourceWeekStart: input.sourceWeekStart, weeks: [] };
        copyWeekSchedule.mockResolvedValue(result);

        await copyWeek(mockReq(input), res);

        expect(copyWeekSchedule).toHaveBeenCalledWith({
            ...input,
            managerId: EMPLOYEE_ID
        });
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(result);
    });
});