import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { requirePasswordChanged } from '../middleware/requirePasswordChanged.js';
import { createBooking, createStaffBooking, cancelBooking, modifyBooking, modifyBookingByStaff, reassignBookingTables, listStaffBookings } from '../controllers/bookingController.js';

const router = Router();

/**
 * POST /api/bookings
 * Create a new booking for an authenticated Hiker.
 */
router.post(
  '/',
  requireAuth,
  requireRole('HIKER'),
  requirePasswordChanged,
  createBooking
);

/**
 * GET /api/bookings/staff?date=&slotId=
 * Lists the active bookings of a slot for staff (MH-13/MH-15).
 */
router.get(
  '/staff',
  requireAuth,
  requireRole('EMPLOYEE', 'WARDEN'),
  listStaffBookings
);

/**
 * POST /api/bookings/staff
 * An employee enters a reservation on behalf of a hiker (MH-07).
 */
router.post(
  '/staff',
  requireAuth,
  requireRole('EMPLOYEE', 'WARDEN'),
  createStaffBooking
);

/**
 * PATCH /api/bookings/:id
 * Modify a booking owned by the authenticated hiker.
 */
router.patch(
  '/:id',
  requireAuth,
  requireRole('HIKER'),
  requirePasswordChanged,
  modifyBooking
);

/**
 * PATCH /api/bookings/:id/staff
 * Lets staff change the party size and dietary requirements of any active
 * booking (MH-13/MH-168), re-allocating tables as needed.
 */
router.patch(
  '/:id/staff',
  requireAuth,
  requireRole('EMPLOYEE', 'WARDEN'),
  modifyBookingByStaff
);

/**
 * PUT /api/bookings/:id/tables
 * Lets staff manually reassign the tables of a booking (MH-13/MH-172),
 * overriding the automatic MH-01 allocation.
 */
router.put(
  '/:id/tables',
  requireAuth,
  requireRole('EMPLOYEE', 'WARDEN'),
  reassignBookingTables
);

/**
 * PATCH /api/bookings/:id/cancel
 * Cancel an active booking.
 */
router.patch(
  '/:id/cancel',
  requireAuth,
  requireRole('WARDEN'), // maybe an EMPLOYEE could do this too (but the user story doesn't specify it)
  cancelBooking
);

export default router;
