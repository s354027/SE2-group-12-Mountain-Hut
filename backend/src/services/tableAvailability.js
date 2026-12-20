import { Op } from 'sequelize';
import { models } from '../db/index.js';
import { ACTIVE_BOOKING_STATUSES } from './slotStatus.js';

/**
 * Calculates the occupancy and remaining capacity of every
 * table assigned to a slot, including fully occupied tables.
 *
 * @param {Array} slotTables - Tables assigned to the slot
 * @param {Array} activeBookings - Bookings that still hold seats
 * @returns {Array} Table availability details
 */
export function calculateTableAvailability(slotTables, activeBookings) {
  const occupiedSeatsMap = {};

  // Calculate the occupied seats for each table.
  for (const booking of activeBookings) {
    for (const table of booking.tables) {
      const seats = table.BookingTable?.allocatedSeats;

      if (!Number.isInteger(seats) || seats < 1) {
        throw new Error('Invalid booking table allocation');
      }

      occupiedSeatsMap[table.id] =
        (occupiedSeatsMap[table.id] ?? 0) + seats;
    }
  }

  // Include all assigned tables, even when fully occupied.
  return slotTables.map(table => {
    const rawTable = table.get({ plain: true });
    const occupiedSeats = occupiedSeatsMap[rawTable.id] || 0;
    const freeSeats = Math.max(0, rawTable.seats - occupiedSeats);

    return {
      id: rawTable.id,
      tableNumber: rawTable.tableNumber,
      totalSeats: rawTable.seats,
      occupiedSeats,
      seats: freeSeats,
      availableSeats: freeSeats
    };
  });
}

/**
 * Retrieves tables with available seats for a given time slot.
 *
 * @param {number} slotId - Time slot ID
 * @returns {Promise<Array>} Tables with residual capacity
 */
export async function findFreeTables( slotId, { transaction, excludeBookingId } = {} ) {
  const { DiningTable, Slot, Booking } = models;
  const slotWithTables = await Slot.findByPk(slotId, {
    include: [
      {
        model: DiningTable,
        as: 'tables',
        through: { attributes: [] }
      }
    ],
    transaction
  });

  if (
    !slotWithTables ||
    !slotWithTables.tables ||
    slotWithTables.tables.length === 0
  ) {
    return [];
  }

  // Retrieve bookings that still occupy seats.
  const bookingWhere = {
    slotId,
    status: { [Op.in]: ACTIVE_BOOKING_STATUSES }
  };

  if (Number.isSafeInteger(excludeBookingId)) {
    bookingWhere.id = {
      [Op.ne]: excludeBookingId
    };
  }

  const activeBookings = await Booking.findAll({
    where: bookingWhere,
    include: [
      {
        model: DiningTable,
        as: 'tables',
        attributes: ['id', 'seats'],
        through: { attributes: ['allocatedSeats'] }
      }
    ],
    transaction
  });

  // Booking allocation only needs tables with free seats.
  return calculateTableAvailability(
    slotWithTables.tables,
    activeBookings
  ).filter(table => table.seats > 0);
}