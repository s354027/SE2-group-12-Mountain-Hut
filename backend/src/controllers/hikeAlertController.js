import { Op } from 'sequelize';

export function createHikeAlertController({
    HikeAlert,
    Hike,
    User
}) {
    /**
     * Retrieves overdue and resolved emergency notifications.
     * Each notification has a stable identifier.
     */
    async function findNotifications(where = {}) {
        const alerts = await HikeAlert.findAll({
            where,
            include: [{
                model: Hike,
                as: 'hike',
                required: true,
                where: {
                    status: {
                        [Op.in]: ['ONGOING', 'RETURNED']
                    }
                },
                attributes: [
                    'id',
                    'destination',
                    'expectedReturnTime',
                    'status'
                ],
                include: [{
                    model: User,
                    as: 'hiker',
                    attributes: [
                        'id',
                        'firstName',
                        'lastName'
                    ]
                }]
            }],
            order: [
                ['createdAt', 'ASC'],
                ['id', 'ASC']
            ]
        });

        const notifications = [];
        const resolvedHikes = new Set();

        for (const alert of alerts) {
            const hike = alert.hike;

            const details = {
                hikeId: hike.id,
                hiker: hike.hiker,
                destination: hike.destination,
                expectedReturnTime: hike.expectedReturnTime
            };

            if (hike.status === 'ONGOING') {
                notifications.push({
                    id: `overdue-${alert.id}`,
                    type: 'OVERDUE',
                    level: alert.level,
                    createdAt: alert.createdAt,
                    ...details
                });
            } else if (hike.status === 'RETURNED') {
                // A returned hike must produce only one
                // resolution notification, regardless of
                // how many overdue alerts were generated.
                if (resolvedHikes.has(hike.id)) {
                    continue;
                }

                resolvedHikes.add(hike.id);

                notifications.push({
                    id: `returned-${hike.id}`,
                    type: 'RETURNED',
                    level: null,
                    createdAt: null,
                    ...details
                });
            }
        }

        return notifications;
    }

    /**
     * Retrieves notifications dismissed by the current
     * staff member during this session.
     */
    function getDismissedIds(req) {
        const dismissals = req.session.hikeAlertDismissals;

        if (dismissals?.userId !== req.session.user.id) {
            return [];
        }

        return dismissals.ids;
    }

    /**
     * GET /api/hike-alerts
     * Returns notifications not dismissed in the current
     * staff session (MH-196).
     */
    async function getHikeAlerts(req, res) {
        try {
            const notifications = await findNotifications();
            const dismissedIds = new Set(getDismissedIds(req));

            const pendingNotifications = notifications.filter(
                notification => !dismissedIds.has(notification.id)
            );

            res.set('Cache-Control', 'no-store');

            return res.status(200).json(pendingNotifications);
        } catch (error) {
            console.error('Error retrieving hike alerts:', error);

            return res.status(500).json({
                error: 'Failed to retrieve hike alerts'
            });
        }
    }

    /**
     * PATCH /api/hike-alerts/:id/ack
     * Dismisses a notification for the current staff session.
     * Does not modify the hike or the original alert.
     */
    async function acknowledgeHikeAlert(req, res) {
        const { id } = req.params;

        const match = /^(overdue|returned)-([1-9]\d*)$/.exec(id);

        if (!match) {
            return res.status(400).json({
                error: 'Invalid notification id'
            });
        }

        const numericId = Number(match[2]);

        if (!Number.isSafeInteger(numericId)) {
            return res.status(400).json({
                error: 'Invalid notification id'
            });
        }

        try {
            const where = match[1] === 'overdue'
                ? { id: numericId }
                : { hikeId: numericId };

            const notifications = await findNotifications(where);

            const exists = notifications.some(
                notification => notification.id === id
            );

            if (!exists) {
                return res.status(404).json({
                    error: 'Notification not found'
                });
            }

            // Store dismissal only in the authenticated session.
            // Repeated acknowledgement requests are idempotent.
            const dismissedIds = new Set(getDismissedIds(req));
            dismissedIds.add(id);

            req.session.hikeAlertDismissals = {
                userId: req.session.user.id,
                ids: [...dismissedIds]
            };

            return res.status(204).end();
        } catch (error) {
            console.error('Error acknowledging hike alert:', error);

            return res.status(500).json({
                error: 'Failed to acknowledge hike alert'
            });
        }
    }

    return {
        getHikeAlerts,
        acknowledgeHikeAlert
    };
}