import { getSlotOccupancy as getSlotOccupancyService } from '../services/occupancyService.js';

/**
 * Validates a calendar date in YYYY-MM-DD format.
 */
function isValidDate(date) {
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return false;
  }

  const parsedDate = new Date(`${date}T00:00:00Z`);

  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date
  );
}

/**
 * GET /api/slots/occupancy?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Returns occupancy information for the selected date range.
 * Accessible only to employees and wardens.
 */
export async function getSlotOccupancy(req, res) {
  const { from, to } = req.query;

  if (!isValidDate(from) || !isValidDate(to)) {
    return res.status(400).json({ error: 'Valid from and to dates in YYYY-MM-DD format are required' });
  }

  if (from > to) {
    return res.status(400).json({ error: 'from must be earlier than or equal to to' });
  }

  try {
    const occupancy = await getSlotOccupancyService(from, to);

    return res.status(200).json(occupancy);
  } catch (error) {
    console.error('Error retrieving slot occupancy:', error);

    return res.status(500).json({ error: 'Failed to retrieve slot occupancy' });
  }
}