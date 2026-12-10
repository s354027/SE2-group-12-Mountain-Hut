import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { requirePasswordChanged } from '../middleware/requirePasswordChanged.js';
import { createHikeController } from '../controllers/hikeController.js';

export function createHikeRouter({ Hike, User, HikePartyMember, sequelize }) {
  const router = Router();
  const { getActiveHikes, createHike, getMyHikes, closeHike, cancelHike, updateHikeParty } = createHikeController({ Hike, User, HikePartyMember, sequelize });

  // Every hike route requires a logged-in user; the role checks below
  // narrow down which role can reach each one.
  router.use(requireAuth);

  /**
   * GET /api/hikes/active
   * Ongoing hikes, for staff monitoring (MH-91/MH-122).
   */
  router.get('/active', requireRole('EMPLOYEE', 'WARDEN'), getActiveHikes);

  /**
   * GET /api/hikes/mine
   * Hikes registered by the authenticated hiker (MH-107).
   */
  router.get('/mine', requireRole('HIKER'), requirePasswordChanged, getMyHikes);

  /**
   * POST /api/hikes
   * Register a new hike for the authenticated hiker (MH-107).
   */
  router.post('/', requireRole('HIKER'), requirePasswordChanged, createHike);

  /**
   * PATCH /api/hikes/:id/close
   * Mark one of the authenticated hiker's own hikes as safely completed
   * (MH-108/MH-22).
   */
  router.patch('/:id/close', requireRole('HIKER'), requirePasswordChanged, closeHike);

  /**
   * PATCH /api/hikes/:id/cancel
   * Cancel one of the authenticated hiker's own hikes that has not started
   * yet (MH-156).
   */
  router.patch('/:id/cancel', requireRole('HIKER'), requirePasswordChanged, cancelHike);

  /**
   * PUT /api/hikes/:id/party
   * Provide or update the party size and the known party members of one of
   * the authenticated hiker's own hikes, until the hike starts (MH-23).
   */
  router.put('/:id/party', requireRole('HIKER'), requirePasswordChanged, updateHikeParty);

  return router;
}
