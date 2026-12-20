import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { createSlotController } from '../controllers/slotController.js';
import { copyWeek } from '../controllers/scheduleController.js';
import { getSlotOccupancy } from '../controllers/occupancyController.js';

export function createSlotRouter({ Slot, DiningTable, Booking }) {
  const router = Router();
  const { getSlots, getSlotById, createSlot, updateSlot, deleteSlot, copyTablesFromSlot } =
    createSlotController({ Slot, DiningTable, Booking });

  // All endpoints require authentication such as EMPLOYEE or WARDEN (MH-34)
  router.use(requireAuth, requireRole('EMPLOYEE', 'WARDEN'));

  router.get('/', getSlots);
  router.get('/occupancy', getSlotOccupancy);
  router.get('/:id', getSlotById);
  router.post('/', createSlot);
  router.put('/:id', updateSlot);
  router.delete('/:id', deleteSlot);
  router.post('/:id/copy-tables', copyTablesFromSlot);
  router.post('/copy-week', requireRole('EMPLOYEE'), copyWeek);
  
  return router;
}