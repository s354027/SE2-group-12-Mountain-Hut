
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBrowser, login } from '../helpers/apiBrowser.js';
import { createBookingTestUsers, TEST_PASSWORD } from '../helpers/bookingFixtures.js';
import { startTestApp } from '../helpers/testApp.js';

// authentication, HTTP requests and SQLite without requiring an SMTP server.
vi.mock('../../src/services/bookingNotifications.js', () => ({
  notifyBookingConfirmed: vi.fn().mockResolvedValue(true),
  notifyBookingModified: vi.fn().mockResolvedValue(true),
  notifyBookingCancelled: vi.fn().mockResolvedValue(true)
}));

// Future dates keep the booking-creation test independent of the current date.
const year = new Date().getUTCFullYear() + 2;
const date = (day) => `${year}-07-${String(day).padStart(2, '0')}`;
const endpoint = '/api/slots/occupancy';
const range = (from, to = from) => `${endpoint}?from=${from}&to=${to}`;
const period = range(date(11), date(13));

let testApp;
let models;
let users;
let employeeBrowser;
let wardenBrowser;
let hikerBrowser;
let tableA;
let tableB;
let emptySlot;
let partialSlot;
let fullSlot;
let cancelledOnlySlot;
let archivedSlot;
let beforeRangeSlot;
let afterRangeSlot;
let lifecycleSlot;

async function createSlot(day, { startTime = '12:00', meal = 'LUNCH', status = 'OPEN' } = {}) {
  const slot = await models.Slot.create({
    date: date(day), startTime, duration: 60, meal, status, totalCapacity: 10
  });
  await models.SlotTable.bulkCreate([
    { slotId: slot.id, tableId: tableA.id },
    { slotId: slot.id, tableId: tableB.id }
  ]);
  return slot;
}

async function seedBooking(slot, hiker, status, seatsA, seatsB) {
  const booking = await models.Booking.create({
    slotId: slot.id,
    hikerId: hiker.id,
    status,
    numberOfPeople: seatsA + seatsB
  });
  const allocations = [[tableA, seatsA], [tableB, seatsB]]
    .filter(([, seats]) => seats > 0)
    .map(([table, seats]) => ({
      bookingId: booking.id, tableId: table.id, allocatedSeats: seats
    }));
  await models.BookingTable.bulkCreate(allocations);
  return booking;
}

beforeAll(async () => {
  testApp = await startTestApp('mh-occupancy-');
  ({ models } = testApp);
  users = await createBookingTestUsers(models, testApp.hashPassword);

  tableA = await models.DiningTable.create({ tableNumber: 1, seats: 4 });
  tableB = await models.DiningTable.create({ tableNumber: 2, seats: 6 });

  // Insert the slots out of chronological order to test response ordering.
  partialSlot = await createSlot(11, { startTime: '19:00', meal: 'DINNER' });
  fullSlot = await createSlot(12);
  afterRangeSlot = await createSlot(14);
  emptySlot = await createSlot(11);
  beforeRangeSlot = await createSlot(10);
  archivedSlot = await createSlot(12, { startTime: '19:00', meal: 'DINNER', status: 'ARCHIVED' });
  cancelledOnlySlot = await createSlot(13);
  lifecycleSlot = await createSlot(20);

  await seedBooking(partialSlot, users.hiker, 'CONFIRMED', 3, 1);
  await seedBooking(partialSlot, users.otherHiker, 'PENDING', 1, 1);
  await seedBooking(partialSlot, users.hiker, 'CANCELLED', 0, 2);
  await seedBooking(fullSlot, users.hiker, 'CONFIRMED', 4, 6);
  await seedBooking(cancelledOnlySlot, users.otherHiker, 'CANCELLED', 2, 1);

  employeeBrowser = await login(testApp.baseUrl, users.employee.email, TEST_PASSWORD);
  wardenBrowser = await login(testApp.baseUrl, users.warden.email, TEST_PASSWORD);
  hikerBrowser = await login(testApp.baseUrl, users.hiker.email, TEST_PASSWORD);
}, 30_000);

afterAll(async () => {
  if (testApp) await testApp.stop();
});

async function getOccupancy(path = period, browser = employeeBrowser) {
  const response = await browser('GET', path);
  expect(response.status).toBe(200);
  expect(Array.isArray(response.data)).toBe(true);
  return response.data;
}

function findSlot(slots, slot) {
  const result = slots.find((entry) => entry.id === slot.id);
  expect(result).toBeDefined();
  return result;
}

function expectOccupancy(entry, slot, { booked, count, seatsA, seatsB }) {
  expect(entry).toMatchObject({
    id: slot.id,
    date: slot.date,
    startTime: slot.startTime,
    duration: slot.duration,
    meal: slot.meal,
    status: slot.status,
    totalSeats: 10,
    bookedSeats: booked,
    remainingSeats: 10 - booked,
    bookingCount: count
  });
  expect(entry.tables).toHaveLength(2);
  expect(entry.tables).toEqual(expect.arrayContaining([
    { id: tableA.id, tableNumber: 1, totalSeats: 4, bookedSeats: seatsA, remainingSeats: 4 - seatsA },
    { id: tableB.id, tableNumber: 2, totalSeats: 6, bookedSeats: seatsB, remainingSeats: 6 - seatsB }
  ]));
  expect(entry.tables.reduce((sum, table) => sum + table.bookedSeats, 0)).toBe(entry.bookedSeats);
  expect(entry.tables.reduce((sum, table) => sum + table.remainingSeats, 0)).toBe(entry.remainingSeats);
}

describe('GET /api/slots/occupancy - integration (MH-182)', () => {
  describe('authentication and staff roles', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const anonymous = createBrowser(testApp.baseUrl);
      const response = await anonymous('GET', period);
      expect(response.status).toBe(401);
    });

    it('rejects authenticated hikers with 403', async () => {
      const response = await hikerBrowser('GET', period);
      expect(response.status).toBe(403);
    });

    it('allows an employee to retrieve occupancy', async () => {
      const slots = await getOccupancy(period, employeeBrowser);
      expect(slots.map((slot) => slot.id)).toContain(partialSlot.id);
    });

    it('allows a warden to retrieve occupancy', async () => {
      const slots = await getOccupancy(period, wardenBrowser);
      expectOccupancy(findSlot(slots, partialSlot), partialSlot, {
        booked: 6, count: 2, seatsA: 4, seatsB: 2
      });
    });
  });

  describe('date validation and filtering', () => {
    it.each([
      ['missing both dates', endpoint],
      ['missing from', `${endpoint}?to=${date(13)}`],
      ['missing to', `${endpoint}?from=${date(11)}`],
      ['invalid format', range(`11/07/${year}`, date(13))],
      ['invalid calendar date', range(`${year}-02-30`, date(13))],
      ['reversed range', range(date(13), date(11))]
    ])('returns 400 for %s', async (_label, path) => {
      const response = await employeeBrowser('GET', path);
      expect(response.status).toBe(400);
      expect(response.data.error).toEqual(expect.any(String));
    });

    it('includes both date boundaries, sorts slots and excludes archived/outside slots', async () => {
      const slots = await getOccupancy();
      const ids = slots.map((slot) => slot.id);
      expect(ids).toEqual([emptySlot.id, partialSlot.id, fullSlot.id, cancelledOnlySlot.id]);
      expect(ids).not.toContain(archivedSlot.id);
      expect(ids).not.toContain(beforeRangeSlot.id);
      expect(ids).not.toContain(afterRangeSlot.id);
    });

    it('accepts a single day when from equals to', async () => {
      const slots = await getOccupancy(range(date(11)));
      expect(slots.map((slot) => slot.id)).toEqual([emptySlot.id, partialSlot.id]);
    });

    it('returns an empty array for a range without scheduled slots', async () => {
      expect(await getOccupancy(range(date(24), date(26)))).toEqual([]);
    });
  });

  describe('occupancy consistent with real bookings', () => {
    it('reports all slot and table seats as available for an empty slot', async () => {
      const slots = await getOccupancy();
      expectOccupancy(findSlot(slots, emptySlot), emptySlot, {
        booked: 0, count: 0, seatsA: 0, seatsB: 0
      });
    });

    it('sums confirmed and pending bookings but excludes cancelled allocations', async () => {
      const slots = await getOccupancy();
      expectOccupancy(findSlot(slots, partialSlot), partialSlot, {
        booked: 6, count: 2, seatsA: 4, seatsB: 2
      });
    });

    it('reports zero remaining seats and includes fully booked tables for a full slot', async () => {
      const slots = await getOccupancy();
      expectOccupancy(findSlot(slots, fullSlot), fullSlot, {
        booked: 10, count: 1, seatsA: 4, seatsB: 6
      });
    });

    it('reports zero occupancy when all bookings are cancelled', async () => {
      const slots = await getOccupancy();
      expectOccupancy(findSlot(slots, cancelledOnlySlot), cancelledOnlySlot, {
        booked: 0, count: 0, seatsA: 0, seatsB: 0
      });
    });

    it('updates slot and table occupancy after creating and cancelling a real booking via the API', async () => {
      const path = range(date(20));
      const initial = await getOccupancy(path);
      expectOccupancy(findSlot(initial, lifecycleSlot), lifecycleSlot, {
        booked: 0, count: 0, seatsA: 0, seatsB: 0
      });

      const created = await hikerBrowser('POST', '/api/bookings', {
        slotId: lifecycleSlot.id, numberOfPeople: 3
      });
      expect(created.status).toBe(201);
      expect(created.data.status).toBe('CONFIRMED');
      expect(created.data.numberOfPeople).toBe(3);
      const allocated = (table) => created.data.tables
        .filter((entry) => entry.id === table.id)
        .reduce((sum, entry) => sum + entry.allocatedSeats, 0);
      const seatsA = allocated(tableA);
      const seatsB = allocated(tableB);
      expect(seatsA + seatsB).toBe(3);

      const booked = await getOccupancy(path);
      expectOccupancy(findSlot(booked, lifecycleSlot), lifecycleSlot, {
        booked: 3, count: 1, seatsA, seatsB
      });

      const cancelled = await wardenBrowser('PATCH', `/api/bookings/${created.data.id}/cancel`);
      expect(cancelled.status).toBe(200);
      expect(cancelled.data.status).toBe('CANCELLED');
      // The record is still in SQLite, but it no longer occupies seats.
      const stored = await models.Booking.findByPk(created.data.id);
      expect(stored.status).toBe('CANCELLED');
      const freed = await getOccupancy(path);
      expectOccupancy(findSlot(freed, lifecycleSlot), lifecycleSlot, {
        booked: 0, count: 0, seatsA: 0, seatsB: 0
      });
    });
  });
});
