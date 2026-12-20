import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { createHikeAlertController } from '../controllers/hikeAlertController.js';

export function createHikeAlertRouter({
    HikeAlert,
    Hike,
    User
}) {
    const router = Router();

    const {
        getHikeAlerts,
        acknowledgeHikeAlert
    } = createHikeAlertController({
        HikeAlert,
        Hike,
        User
    });

    // Emergency notifications are accessible only to staff.
    router.use(
        requireAuth,
        requireRole('EMPLOYEE', 'WARDEN')
    );

    router.get('/', getHikeAlerts);

    router.patch('/:id/ack', acknowledgeHikeAlert);

    return router;
}