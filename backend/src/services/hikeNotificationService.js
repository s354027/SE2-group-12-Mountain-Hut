import { Op } from 'sequelize';
import { models } from '../db/index.js';
import {
    sendOverdueHikeEmail,
    sendHikerReturnedEmail
} from './emailService.js';

/**
 * Sends pending hike notifications to wardens (MH-193).
 *
 * Successful SMTP submissions are persisted individually,
 * so failed notifications can be retried on the next cycle.
 */
export async function notifyWardens() {
    const {
        Hike,
        HikeAlert,
        User,
        HikeEmailDelivery
    } = models;

    // Retrieve all wardens who can receive email notifications.
    const wardens = await User.findAll({
        where: {
            role: 'WARDEN',
            email: { [Op.ne]: null }
        },
        attributes: ['id', 'firstName', 'lastName', 'email']
    });

    if (wardens.length === 0) {
        return;
    }

    // Only hikes for which at least one alert was generated
    // are relevant to the emergency notification process.
    const hikes = await Hike.findAll({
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

    for (const hike of hikes) {
        const deliveries = await HikeEmailDelivery.findAll({
            where: { hikeId: hike.id }
        });

        const hikerName =
            `${hike.hiker.firstName} ${hike.hiker.lastName}`;

        const levels = hike.alerts
            .map(alert => alert.level)
            .sort((a, b) => a - b);

        for (const warden of wardens) {
            const sentEvents = new Set(
                deliveries
                    .filter(delivery => delivery.wardenId === warden.id)
                    .map(delivery => delivery.event)
            );

            const wardenName =
                `${warden.firstName} ${warden.lastName}`;

            const emailArgs = [
                warden.email,
                wardenName,
                hike.id,
                hikerName,
                hike.destination,
                hike.expectedReturnTime
            ];

            if (hike.status === 'ONGOING') {
                for (const level of levels) {
                    const event = `OVERDUE_${level}`;

                    if (sentEvents.has(event)) {
                        continue;
                    }

                    // Recheck the status before sending.
                    // The hiker may have returned during this cycle.
                    const currentHike = await Hike.findByPk(
                        hike.id,
                        { attributes: ['status'] }
                    );

                    if (currentHike?.status !== 'ONGOING') {
                        break;
                    }

                    const sent = await sendOverdueHikeEmail(
                        ...emailArgs,
                        level
                    );

                    if (sent) {
                        await HikeEmailDelivery.create({
                            hikeId: hike.id,
                            wardenId: warden.id,
                            event
                        });
                    }
                }
            } else if (hike.status === 'RETURNED') {
                // Send the resolution email only to a warden
                // who previously received a missing-hiker alert.
                const previouslyNotified = [...sentEvents].some(
                    event => event.startsWith('OVERDUE_')
                );

                if (
                    !previouslyNotified ||
                    sentEvents.has('RETURNED')
                ) {
                    continue;
                }

                const sent = await sendHikerReturnedEmail(
                    ...emailArgs
                );

                if (sent) {
                    await HikeEmailDelivery.create({
                        hikeId: hike.id,
                        wardenId: warden.id,
                        event: 'RETURNED'
                    });
                }
            }
        }
    }
}