import { Op } from 'sequelize';
import { models } from '../db/index.js';
import { calculateTableAvailability } from './tableAvailability.js';
import {
  ACTIVE_BOOKING_STATUSES,
  ARCHIVED_STATUS
} from './slotStatus.js';

/**
 * Retrieves occupancy information for all scheduled slots
 * within the selected date range (MH-12).
 *
 * @param {string} from - First date, inclusive (YYYY-MM-DD)
 * @param {string} to - Last date, inclusive (YYYY-MM-DD)
 * @returns {Promise<Array>} Occupancy details for each slot
 */
export async function getSlotOccupancy(from, to) {
  const { Slot, DiningTable, Booking } = models;

  const slots = await Slot.findAll({
    where: {
      date: {
        [Op.between]: [from, to]
      },
      status: {
        [Op.ne]: ARCHIVED_STATUS
      }
    },
    include: [
      {
        model: DiningTable,
        as: 'tables',
        attributes: ['id', 'tableNumber', 'seats'],
        through: { attributes: [] }
      },
      {
        model: Booking,
        as: 'bookings',
        attributes: ['id', 'numberOfPeople'],
        where: {
          status: {
            [Op.in]: ACTIVE_BOOKING_STATUSES
          }
        },
        required: false,
        include: [
          {
            model: DiningTable,
            as: 'tables',
            attributes: ['id', 'seats'],
            through: {
              attributes: ['allocatedSeats']
            }
          }
        ]
      }
    ],
    order: [
      ['date', 'ASC'],
      ['startTime', 'ASC']
    ]
  });

  return slots.map(slot => {
    const activeBookings = slot.bookings;

    const totalSeats = slot.totalCapacity;

    const bookedSeats = activeBookings.reduce(
      (sum, booking) => sum + booking.numberOfPeople,
      0
    );

    const remainingSeats = Math.max(
      0,
      totalSeats - bookedSeats
    );

    // Reuse the same table occupancy calculation used
    // by the booking allocation service.
    const tables = calculateTableAvailability(
      slot.tables,
      activeBookings
    ).map(table => ({
      id: table.id,
      tableNumber: table.tableNumber,
      totalSeats: table.totalSeats,
      bookedSeats: table.occupiedSeats,
      remainingSeats: table.availableSeats
    }));

    return {
      id: slot.id,
      date: slot.date,
      startTime: slot.startTime,
      duration: slot.duration,
      meal: slot.meal,
      status: slot.status,
      totalSeats,
      bookedSeats,
      remainingSeats,
      bookingCount: activeBookings.length,
      tables
    };
  });
}