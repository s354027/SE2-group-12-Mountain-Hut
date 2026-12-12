// MH-161: integration tests for "GET /api/bookings/staff", the staff
// reservations list used by MH-13 (change a reservation) and MH-15
// (cancel a reservation) to review a slot's active bookings.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';
import { createBrowser as createApiBrowser, login as loginWithPassword } from '../helpers/apiBrowser.js';
import { startTestApp } from '../helpers/testApp.js';
import { createBookingTestUsers, TEST_PASSWORD } from '../helpers/bookingFixtures.js';

vi.mock('../../src/services/emailService.js', () => ({
  sendBookingConfirmation: vi.fn().mockResolvedValue(true),
  verifyTransporter: vi.fn()
}));

let testApp;
let models;
let baseUrl;
let hiker;
let employee;
let warden;
let slot;
let otherDateSlot;

beforeAll(async () => {
  testApp = await startTestApp('mh-staff-bookings-list-');
  ({ models, baseUrl } = testApp);

  ({ hiker, employee, warden } = await createBookingTestUsers(models, testApp.hashPassword));

  slot = await models.Slot.create({
    date: '2030-08-20',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 8,
    status: 'OPEN'
  });

  otherDateSlot = await models.Slot.create({
    date: '2030-08-21',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 8,
    status: 'OPEN'
  });

  const tables = await models.DiningTable.bulkCreate([
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 4 }
  ]);

  await models.SlotTable.bulkCreate(
    tables.map((table) => ({ slotId: slot.id, tableId: table.id }))
  );
});

beforeEach(async () => {
  await models.BookingTable.destroy({ where: {} });
  await models.Booking.destroy({ where: {} });
});

afterAll(async () => {
  await testApp.stop();
});

async function login(email) {
  return loginWithPassword(baseUrl, email, TEST_PASSWORD);
}

function listUrl(slotId, date) {
  return `/api/bookings/staff?date=${date}&slotId=${slotId}`;
}

describe('GET /api/bookings/staff (MH-161)', () => {
  it('lists the active bookings of a slot with hiker, tables and requirements, for an employee', async () => {
    const hikerBrowser = await login(hiker.email);

    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2,
      dietaryRequirements: [{ allergies: true, description: 'Peanuts' }]
    });
    expect(created.status).toBe(201);

    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
    expect(response.data[0]).toMatchObject({
      id: created.data.id,
      numberOfPeople: 2,
      dietaryRequirements: [{ allergies: true, description: 'Peanuts' }],
      hiker: {
        id: hiker.id,
        firstName: hiker.firstName,
        lastName: hiker.lastName,
        email: hiker.email,
        phone: hiker.phone
      }
    });
    expect(response.data[0].tables).toHaveLength(1);
    expect(response.data[0].tables[0]).toMatchObject({
      tableNumber: expect.any(Number),
      allocatedSeats: 2
    });
  });

  it('also allows a warden to list the bookings', async () => {
    const hikerBrowser = await login(hiker.email);
    await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const wardenBrowser = await login(warden.email);
    const response = await wardenBrowser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
  });

  it('excludes cancelled bookings', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const wardenBrowser = await login(warden.email);
    const cancelled = await wardenBrowser('PATCH', `/api/bookings/${created.data.id}/cancel`);
    expect(cancelled.status).toBe(200);

    const response = await wardenBrowser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it('returns an empty list for a slot without bookings', async () => {
    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it('rejects an unauthenticated request (401)', async () => {
    const browser = createApiBrowser(baseUrl);
    const response = await browser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(401);
  });

  it('rejects a hiker (403)', async () => {
    const hikerBrowser = await login(hiker.email);
    const response = await hikerBrowser('GET', listUrl(slot.id, slot.date));

    expect(response.status).toBe(403);
  });

  it('rejects an invalid slotId (400)', async () => {
    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl('not-a-number', slot.date));

    expect(response.status).toBe(400);
  });

  it('rejects an invalid date (400)', async () => {
    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl(slot.id, 'not-a-date'));

    expect(response.status).toBe(400);
  });

  it('returns 404 when the slot does not match the given date', async () => {
    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl(slot.id, otherDateSlot.date));

    expect(response.status).toBe(404);
  });

  it('returns 404 for a non-existent slot', async () => {
    const employeeBrowser = await login(employee.email);
    const response = await employeeBrowser('GET', listUrl(999999, slot.date));

    expect(response.status).toBe(404);
  });
});
