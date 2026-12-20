import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Op } from 'sequelize';

const { findAll, DiningTable, Booking } = vi.hoisted(() => ({
  findAll: vi.fn(),
  DiningTable: {},
  Booking: {},
}));

vi.mock('../../src/db/index.js', () => ({
  models: { Slot: { findAll }, DiningTable, Booking },
}));

import { getSlotOccupancy } from '../../src/services/occupancyService.js';

const DATE = '2030-07-17';

function table(id, tableNumber, seats) {
  const data = { id, tableNumber, seats };
  return { ...data, get: () => ({ ...data }) };
}

function booking(id, status, allocations) {
  return {
    id,
    status,
    numberOfPeople: allocations.reduce((sum, [, seats]) => sum + seats, 0),
    tables: allocations.map(([id, allocatedSeats]) => ({
      id,
      BookingTable: { allocatedSeats },
    })),
  };
}

function slot(bookings = [], overrides = {}) {
  return {
    id: 1,
    date: DATE,
    startTime: '12:00:00',
    duration: 60,
    meal: 'LUNCH',
    status: 'OPEN',
    totalCapacity: 10,
    tables: [table(1, 1, 4), table(2, 2, 6)],
    bookings,
    ...overrides,
  };
}

function expectedTable(id, totalSeats, bookedSeats, remainingSeats) {
  return { id, tableNumber: id, totalSeats, bookedSeats, remainingSeats };
}

describe('getSlotOccupancy (MH-180)', () => {
  beforeEach(() => {
    findAll.mockReset();
  });

  it('returns an empty array when there are no scheduled slots', async () => {
    findAll.mockResolvedValue([]);
    await expect(getSlotOccupancy(DATE, DATE)).resolves.toEqual([]);
  });

  it('reports all seats and tables as available for an empty slot', async () => {
    findAll.mockResolvedValue([slot()]);

    await expect(getSlotOccupancy(DATE, DATE)).resolves.toEqual([{
      id: 1, date: DATE, startTime: '12:00:00', duration: 60,
      meal: 'LUNCH', status: 'OPEN', totalSeats: 10,
      bookedSeats: 0, remainingSeats: 10, bookingCount: 0,
      tables: [expectedTable(1, 4, 0, 4), expectedTable(2, 6, 0, 6)],
    }]);
  });

  it('adds pending and confirmed bookings and computes per-table occupancy', async () => {
    findAll.mockResolvedValue([slot([
      booking(1, 'CONFIRMED', [[1, 2]]),
      booking(2, 'PENDING', [[1, 1], [2, 2]]),
    ])]);

    const [result] = await getSlotOccupancy(DATE, DATE);
    expect(result).toMatchObject({
      totalSeats: 10, bookedSeats: 5, remainingSeats: 5, bookingCount: 2,
      tables: [expectedTable(1, 4, 3, 1), expectedTable(2, 6, 2, 4)],
    });
  });

  it('reports zero remaining seats and retains fully booked tables for a full slot', async () => {
    findAll.mockResolvedValue([slot([
      booking(1, 'CONFIRMED', [[1, 4]]),
      booking(2, 'CONFIRMED', [[2, 6]]),
    ])]);

    const [result] = await getSlotOccupancy(DATE, DATE);
    expect(result).toMatchObject({
      totalSeats: 10, bookedSeats: 10, remainingSeats: 0, bookingCount: 2,
      tables: [expectedTable(1, 4, 4, 0), expectedTable(2, 6, 6, 0)],
    });
  });

  it('requests only active bookings so cancelled bookings do not occupy seats', async () => {
    const allBookings = [
      booking(1, 'CONFIRMED', [[1, 2]]),
      booking(2, 'PENDING', [[2, 1]]),
      booking(3, 'CANCELLED', [[1, 2], [2, 5]]),
    ];
    // Cancellation filtering happens in the ORM query, not in the service's
    // aggregation. Simulate that query boundary and verify its actual filter.
    findAll.mockImplementation(async ({ include }) => {
      const bookingInclude = include.find((entry) => entry.as === 'bookings');
      const statuses = bookingInclude.where.status[Op.in];
      return [slot(allBookings.filter((item) => statuses.includes(item.status)))];
    });

    const [result] = await getSlotOccupancy(DATE, DATE);
    const query = findAll.mock.calls[0][0];
    const bookingInclude = query.include.find((entry) => entry.as === 'bookings');
    expect(bookingInclude.model).toBe(Booking);
    expect(bookingInclude.where.status[Op.in]).toEqual(['PENDING', 'CONFIRMED']);
    expect(bookingInclude.required).toBe(false);
    expect(result).toMatchObject({
      bookedSeats: 3, remainingSeats: 7, bookingCount: 2,
      tables: [expectedTable(1, 4, 2, 2), expectedTable(2, 6, 1, 5)],
    });
  });

  it('queries the inclusive date range, excludes archived slots and requests allocated seats', async () => {
    findAll.mockResolvedValue([]);
    await getSlotOccupancy(DATE, '2030-07-23');

    expect(findAll).toHaveBeenCalledTimes(1);
    const query = findAll.mock.calls[0][0];
    expect(query.where).toEqual({
      date: { [Op.between]: [DATE, '2030-07-23'] },
      status: { [Op.ne]: 'ARCHIVED' },
    });
    expect(query.order).toEqual([['date', 'ASC'], ['startTime', 'ASC']]);
    const bookingInclude = query.include.find((entry) => entry.as === 'bookings');
    expect(bookingInclude.include).toEqual([
      expect.objectContaining({
        model: DiningTable,
        as: 'tables',
        through: { attributes: ['allocatedSeats'] },
      }),
    ]);
  });
});
