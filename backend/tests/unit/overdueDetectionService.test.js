import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Op, Transaction } from 'sequelize';

const { transaction, findAll, create, HikeAlert } = vi.hoisted(() => {
    const create = vi.fn();

    return {
        transaction: vi.fn(),
        findAll: vi.fn(),
        create,
        HikeAlert: { create }
    };
});

vi.mock('../../src/db/index.js', () => ({
    sequelize: { transaction },
    models: { Hike: { findAll }, HikeAlert }
}));

import { detectOverdueHikes } from '../../src/services/overdueDetectionService.js';

const HOUR = 3600000;
const NOW = new Date('2030-01-15T12:00:00Z');
const tx = {};

// Creates a hike with a configurable delay and existing alerts.
function hike(delay, levels = [], id = 1) {
    return {
        id,
        expectedReturnTime: new Date(NOW.getTime() - delay),
        alerts: levels.map(level => ({ level }))
    };
}

// Simulates the ORM filtering conditions.
function mockHikes(rows) {
    findAll.mockImplementation(async ({ where }) =>
        rows.filter(row =>
            row.status === where.status &&
            row.expectedReturnTime <= where.expectedReturnTime[Op.lte]
        )
    );
}

describe('detectOverdueHikes (MH-201)', () => {
    beforeEach(() => {
        vi.resetAllMocks();

        transaction.mockImplementation(
            async (_options, callback) => callback(tx)
        );

        findAll.mockResolvedValue([]);

        create.mockImplementation(async data => ({ ...data }));
    });

    // Database query and transaction configuration.
    it('selects only ongoing hikes due at or before the two-hour cutoff', async () => {
        await expect(detectOverdueHikes(NOW)).resolves.toEqual([]);

        expect(transaction).toHaveBeenCalledWith(
            { type: Transaction.TYPES.IMMEDIATE },
            expect.any(Function)
        );

        expect(findAll).toHaveBeenCalledWith({
            where: {
                status: 'ONGOING',
                expectedReturnTime: {
                    [Op.lte]: new Date(NOW.getTime() - 2 * HOUR)
                }
            },
            include: [{
                model: HikeAlert,
                as: 'alerts',
                attributes: ['level'],
                required: false
            }],
            order: [['expectedReturnTime', 'ASC']],
            transaction: tx
        });

        expect(create).not.toHaveBeenCalled();
    });

    // Delays below the minimum threshold.
    it.each([
        0,
        HOUR,
        2 * HOUR - 1
    ])('ignores a delay of %i ms below the threshold', async delay => {
        mockHikes([
            { ...hike(delay), status: 'ONGOING' }
        ]);

        await expect(detectOverdueHikes(NOW)).resolves.toEqual([]);

        expect(create).not.toHaveBeenCalled();
    });

    // Exact alert thresholds from 2 to 6 hours.
    it.each([
        2, 3, 4, 5, 6
    ])('creates all due levels at exactly %i hours', async level => {
        findAll.mockResolvedValue([
            hike(level * HOUR)
        ]);

        const expected = Array.from(
            { length: level - 1 },
            (_, i) => i + 2
        );

        const alerts = await detectOverdueHikes(NOW);

        expect(alerts.map(alert => alert.level)).toEqual(expected);

        expect(create).toHaveBeenCalledTimes(expected.length);

        expected.forEach((value, i) => {
            expect(create).toHaveBeenNthCalledWith(
                i + 1,
                {
                    hikeId: 1,
                    level: value,
                    createdAt: NOW
                },
                { transaction: tx }
            );
        });
    });

    // Alerts must not be generated before their thresholds.
    it.each([
        3, 4, 5, 6
    ])('does not reach level %i one millisecond early', async level => {
        findAll.mockResolvedValue([
            hike(level * HOUR - 1)
        ]);

        const alerts = await detectOverdueHikes(NOW);

        expect(alerts.map(alert => alert.level)).toEqual(
            Array.from(
                { length: level - 2 },
                (_, i) => i + 2
            )
        );
    });

    it('caps the number of alerts at five even after a long downtime', async () => {
        findAll.mockResolvedValue([
            hike(24 * HOUR)
        ]);

        const alerts = await detectOverdueHikes(NOW);

        expect(alerts.map(alert => alert.level))
            .toEqual([2, 3, 4, 5, 6]);
    });

    // Missing levels and duplicate prevention.
    it('recovers missing levels without recreating existing levels', async () => {
        findAll.mockResolvedValue([
            hike(6 * HOUR, [2, 4, 6])
        ]);

        const alerts = await detectOverdueHikes(NOW);

        expect(alerts.map(alert => alert.level)).toEqual([3, 5]);

        expect(create).toHaveBeenCalledTimes(2);
    });

    it('is idempotent when called repeatedly with the same reference time', async () => {
        const row = hike(4 * HOUR);

        findAll.mockResolvedValue([row]);

        create.mockImplementation(async data => {
            row.alerts.push({ level: data.level });
            return data;
        });

        const alerts = await detectOverdueHikes(NOW);

        expect(alerts.map(alert => alert.level)).toEqual([2, 3, 4]);

        await expect(detectOverdueHikes(NOW)).resolves.toEqual([]);

        expect(create).toHaveBeenCalledTimes(3);
    });

    // Returned and cancelled hikes must be ignored.
    it.each([
        'RETURNED',
        'CANCELLED'
    ])('excludes %s hikes from detection', async status => {
        mockHikes([
            {
                ...hike(8 * HOUR, [2], 1),
                status
            },
            {
                ...hike(2 * HOUR, [], 2),
                status: 'ONGOING'
            }
        ]);

        const alerts = await detectOverdueHikes(NOW);

        expect(
            alerts.map(({ hikeId, level }) => [hikeId, level])
        ).toEqual([[2, 2]]);

        expect(create).toHaveBeenCalledTimes(1);
    });

    it('handles different hikes independently', async () => {
        findAll.mockResolvedValue([
            hike(5 * HOUR, [2, 3, 4], 1),
            hike(3 * HOUR, [], 2)
        ]);

        const alerts = await detectOverdueHikes(NOW);

        expect(
            alerts.map(({ hikeId, level }) => [hikeId, level])
        ).toEqual([
            [1, 5],
            [2, 2],
            [2, 3]
        ]);
    });

    // Default reference time.
    it('uses the current time if no reference time is supplied', async () => {
        vi.useFakeTimers();

        try {
            vi.setSystemTime(NOW);

            await detectOverdueHikes();

            expect(
                findAll.mock.calls[0][0].where.expectedReturnTime[Op.lte]
            ).toEqual(
                new Date(NOW.getTime() - 2 * HOUR)
            );
        } finally {
            vi.useRealTimers();
        }
    });

    // Invalid input.
    it.each([
        null,
        '2030-01-15',
        new Date(NaN)
    ])('rejects invalid reference time %s', async now => {
        await expect(detectOverdueHikes(now))
            .rejects.toThrow(TypeError);

        expect(transaction).not.toHaveBeenCalled();
    });

    // Database failures.
    it('propagates a database read failure', async () => {
        findAll.mockRejectedValue(new Error('Read failed'));

        await expect(detectOverdueHikes(NOW))
            .rejects.toThrow('Read failed');

        expect(create).not.toHaveBeenCalled();
    });

    it('propagates a creation failure and stops processing further levels', async () => {
        findAll.mockResolvedValue([
            hike(6 * HOUR)
        ]);

        create.mockRejectedValueOnce(new Error('Write failed'));

        await expect(detectOverdueHikes(NOW))
            .rejects.toThrow('Write failed');

        expect(create).toHaveBeenCalledTimes(1);
    });
});