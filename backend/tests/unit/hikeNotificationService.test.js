import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Op } from 'sequelize';

const {
    User,
    Hike,
    HikeAlert,
    HikeEmailDelivery,
    sendOverdueHikeEmail,
    sendHikerReturnedEmail
} = vi.hoisted(() => ({
    User: {
        findAll: vi.fn()
    },
    Hike: {
        findAll: vi.fn(),
        findByPk: vi.fn()
    },
    HikeAlert: {},
    HikeEmailDelivery: {
        findAll: vi.fn(),
        create: vi.fn()
    },
    sendOverdueHikeEmail: vi.fn(),
    sendHikerReturnedEmail: vi.fn()
}));

vi.mock('../../src/db/index.js', () => ({
    models: {
        User,
        Hike,
        HikeAlert,
        HikeEmailDelivery
    }
}));

vi.mock('../../src/services/emailService.js', () => ({
    sendOverdueHikeEmail,
    sendHikerReturnedEmail
}));

import {
    notifyWardens
} from '../../src/services/hikeNotificationService.js';

const WARDENS = [
    {
        id: 3,
        firstName: 'Demo',
        lastName: 'Warden',
        email: 'warden@example.com'
    },
    {
        id: 4,
        firstName: 'Second',
        lastName: 'Warden',
        email: 'second@example.com'
    }
];

const EXPECTED_RETURN = new Date('2030-01-15T12:00:00Z');

// Creates a hike with configurable status and alert levels.
function hike(status = 'ONGOING', levels = [2]) {
    return {
        id: 42,
        status,
        hiker: {
            firstName: 'Demo',
            lastName: 'Hiker'
        },
        destination: 'Rifugio Sella',
        expectedReturnTime: EXPECTED_RETURN,
        alerts: levels.map(level => ({ level }))
    };
}

// Creates an email delivery record.
function delivery(event, wardenId = 3) {
    return {
        hikeId: 42,
        wardenId,
        event
    };
}

// Expected arguments passed to the email service.
function args(warden = WARDENS[0]) {
    return [
        warden.email,
        `${warden.firstName} ${warden.lastName}`,
        42,
        'Demo Hiker',
        'Rifugio Sella',
        EXPECTED_RETURN
    ];
}

describe('notifyWardens (MH-201)', () => {
    beforeEach(() => {
        vi.resetAllMocks();

        User.findAll.mockResolvedValue([WARDENS[0]]);
        Hike.findAll.mockResolvedValue([hike()]);
        Hike.findByPk.mockResolvedValue({
            status: 'ONGOING'
        });

        HikeEmailDelivery.findAll.mockResolvedValue([]);
        HikeEmailDelivery.create.mockResolvedValue({});

        sendOverdueHikeEmail.mockResolvedValue(true);
        sendHikerReturnedEmail.mockResolvedValue(true);
    });

    // Recipient selection.

    it('selects wardens with email addresses and stops if none exist', async () => {
        User.findAll.mockResolvedValue([]);

        await notifyWardens();

        expect(User.findAll).toHaveBeenCalledWith({
            where: {
                role: 'WARDEN',
                email: { [Op.ne]: null }
            },
            attributes: [
                'id',
                'firstName',
                'lastName',
                'email'
            ]
        });

        expect(Hike.findAll).not.toHaveBeenCalled();
    });

    // Hike selection.

    it('selects ongoing and returned hikes with generated alerts', async () => {
        Hike.findAll.mockResolvedValue([]);

        await notifyWardens();

        expect(Hike.findAll).toHaveBeenCalledWith({
            where: {
                status: {
                    [Op.in]: ['ONGOING', 'RETURNED']
                }
            },
            include: [
                {
                    model: HikeAlert,
                    as: 'alerts',
                    required: true,
                    attributes: ['level']
                },
                {
                    model: User,
                    as: 'hiker',
                    attributes: ['firstName', 'lastName']
                }
            ]
        });

        expect(sendOverdueHikeEmail).not.toHaveBeenCalled();
        expect(sendHikerReturnedEmail).not.toHaveBeenCalled();
    });

    // Overdue email delivery.

    it('sends each level in order to every warden and records successful submissions', async () => {
        User.findAll.mockResolvedValue(WARDENS);

        Hike.findAll.mockResolvedValue([
            hike('ONGOING', [3, 2])
        ]);

        await notifyWardens();

        expect(sendOverdueHikeEmail.mock.calls).toEqual([
            [...args(), 2],
            [...args(), 3],
            [...args(WARDENS[1]), 2],
            [...args(WARDENS[1]), 3]
        ]);

        expect(
            HikeEmailDelivery.create.mock.calls.flat()
        ).toEqual([
            delivery('OVERDUE_2'),
            delivery('OVERDUE_3'),
            delivery('OVERDUE_2', 4),
            delivery('OVERDUE_3', 4)
        ]);
    });

    it('skips deliveries already recorded for the specific warden', async () => {
        User.findAll.mockResolvedValue(WARDENS);

        HikeEmailDelivery.findAll.mockResolvedValue([
            delivery('OVERDUE_2')
        ]);

        await notifyWardens();

        expect(sendOverdueHikeEmail)
            .toHaveBeenCalledExactlyOnceWith(
                ...args(WARDENS[1]),
                2
            );

        expect(HikeEmailDelivery.create)
            .toHaveBeenCalledExactlyOnceWith(
                delivery('OVERDUE_2', 4)
            );
    });

    // Retry and duplicate prevention.

    it('retries failed submissions but not successful ones on the next cycle', async () => {
        User.findAll.mockResolvedValue(WARDENS);

        const recorded = [];

        HikeEmailDelivery.findAll.mockImplementation(
            async () => [...recorded]
        );

        HikeEmailDelivery.create.mockImplementation(
            async data => {
                recorded.push(data);
                return data;
            }
        );

        sendOverdueHikeEmail
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);

        await notifyWardens();

        expect(recorded).toEqual([
            delivery('OVERDUE_2')
        ]);

        await notifyWardens();

        expect(sendOverdueHikeEmail.mock.calls).toEqual([
            [...args(), 2],
            [...args(WARDENS[1]), 2],
            [...args(WARDENS[1]), 2]
        ]);

        expect(recorded).toEqual([
            delivery('OVERDUE_2'),
            delivery('OVERDUE_2', 4)
        ]);

        // Both wardens have now been notified.
        await notifyWardens();

        expect(sendOverdueHikeEmail)
            .toHaveBeenCalledTimes(3);

        expect(HikeEmailDelivery.create)
            .toHaveBeenCalledTimes(2);
    });

    // Status changes during a notification cycle.

    it.each([
        { status: 'RETURNED' },
        { status: 'CANCELLED' },
        null
    ])('does not send an overdue email if the hike is no longer ongoing (%j)', async current => {
        Hike.findByPk.mockResolvedValue(current);

        await notifyWardens();

        expect(sendOverdueHikeEmail).not.toHaveBeenCalled();
        expect(HikeEmailDelivery.create).not.toHaveBeenCalled();
    });

    it('stops sending additional levels when safe arrival occurs during a cycle', async () => {
        Hike.findAll.mockResolvedValue([
            hike('ONGOING', [2, 3])
        ]);

        Hike.findByPk
            .mockResolvedValueOnce({
                status: 'ONGOING'
            })
            .mockResolvedValueOnce({
                status: 'RETURNED'
            });

        await notifyWardens();

        expect(sendOverdueHikeEmail)
            .toHaveBeenCalledExactlyOnceWith(
                ...args(),
                2
            );

        expect(HikeEmailDelivery.create)
            .toHaveBeenCalledExactlyOnceWith(
                delivery('OVERDUE_2')
            );
    });

    // Resolution notifications.

    it('sends a single resolution email only to a previously notified warden', async () => {
        User.findAll.mockResolvedValue(WARDENS);

        Hike.findAll.mockResolvedValue([
            hike('RETURNED', [2, 3])
        ]);

        HikeEmailDelivery.findAll.mockResolvedValue([
            delivery('OVERDUE_2'),
            delivery('OVERDUE_3')
        ]);

        await notifyWardens();

        expect(sendOverdueHikeEmail).not.toHaveBeenCalled();

        expect(sendHikerReturnedEmail)
            .toHaveBeenCalledExactlyOnceWith(
                ...args()
            );

        expect(HikeEmailDelivery.create)
            .toHaveBeenCalledExactlyOnceWith(
                delivery('RETURNED')
            );
    });

    it.each([
        {
            name: 'no previous overdue email',
            records: []
        },
        {
            name: 'resolution already sent',
            records: [
                delivery('OVERDUE_2'),
                delivery('RETURNED')
            ]
        }
    ])('skips a resolution when $name', async ({ records }) => {
        Hike.findAll.mockResolvedValue([
            hike('RETURNED')
        ]);

        HikeEmailDelivery.findAll.mockResolvedValue(records);

        await notifyWardens();

        expect(sendHikerReturnedEmail).not.toHaveBeenCalled();
        expect(HikeEmailDelivery.create).not.toHaveBeenCalled();
    });

    it('retries a failed resolution email and records it only on success', async () => {
        Hike.findAll.mockResolvedValue([
            hike('RETURNED')
        ]);

        HikeEmailDelivery.findAll.mockResolvedValue([
            delivery('OVERDUE_2')
        ]);

        sendHikerReturnedEmail.mockResolvedValueOnce(false);

        await notifyWardens();

        expect(HikeEmailDelivery.create).not.toHaveBeenCalled();

        await notifyWardens();

        expect(sendHikerReturnedEmail)
            .toHaveBeenCalledTimes(2);

        expect(HikeEmailDelivery.create)
            .toHaveBeenCalledExactlyOnceWith(
                delivery('RETURNED')
            );
    });

    // Defensive status handling.

    it('does not send notifications for an unexpected hike status', async () => {
        Hike.findAll.mockResolvedValue([
            hike('CANCELLED')
        ]);

        await notifyWardens();

        expect(sendOverdueHikeEmail).not.toHaveBeenCalled();
        expect(sendHikerReturnedEmail).not.toHaveBeenCalled();
        expect(HikeEmailDelivery.create).not.toHaveBeenCalled();
    });
});