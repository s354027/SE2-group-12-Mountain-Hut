import { Op, Transaction } from 'sequelize';
import { sequelize, models } from '../db/index.js';

const HOUR_MS = 60 * 60 * 1000;
const MIN_ALERT_LEVEL = 2;
const MAX_ALERT_LEVEL = 6;

/**
 * Detects overdue hikes and creates missing alerts (MH-191).
 *
 * Alerts are generated at each overdue threshold from 2 to 6 hours.
 * Previously generated alerts are not duplicated.
 * Returned and cancelled hikes are ignored.
 *
 * @param {Date} now - Reference time for overdue detection
 * @returns {Promise<Array>} Newly created hike alerts
 */
export async function detectOverdueHikes(now = new Date()) {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
        throw new TypeError('Invalid reference time');
    }

    const { Hike, HikeAlert } = models;

    // Only hikes overdue by at least two hours are eligible.
    const cutoff = new Date(
        now.getTime() - MIN_ALERT_LEVEL * HOUR_MS
    );

    return sequelize.transaction(
        { type: Transaction.TYPES.IMMEDIATE },
        async transaction => {
            const overdueHikes = await Hike.findAll({
                where: {
                    status: 'ONGOING',
                    expectedReturnTime: {
                        [Op.lte]: cutoff
                    }
                },
                include: [{
                    model: HikeAlert,
                    as: 'alerts',
                    attributes: ['level'],
                    required: false
                }],
                order: [['expectedReturnTime', 'ASC']],
                transaction
            });

            const createdAlerts = [];

            for (const hike of overdueHikes) {
                const overdueHours = Math.floor(
                    (now.getTime() -
                        hike.expectedReturnTime.getTime()) / HOUR_MS
                );

                // Never generate alerts beyond the six-hour threshold.
                const maxLevel = Math.min(
                    overdueHours,
                    MAX_ALERT_LEVEL
                );

                // Collect levels that have already been generated.
                const existingLevels = new Set(
                    hike.alerts.map(alert => alert.level)
                );

                // Generate every missing alert up to the current threshold.
                for (
                    let level = MIN_ALERT_LEVEL;
                    level <= maxLevel;
                    level++
                ) {
                    if (existingLevels.has(level)) {
                        continue;
                    }

                    const alert = await HikeAlert.create({
                        hikeId: hike.id,
                        level,
                        createdAt: now
                    }, { transaction });

                    createdAlerts.push(alert);
                }
            }

            return createdAlerts;
        }
    );
}