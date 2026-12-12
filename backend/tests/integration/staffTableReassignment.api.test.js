// MH-172: integration tests for "PUT /api/bookings/:id/tables", letting
// staff (MH-13) manually reassign the tables of a booking, overriding the
// automatic MH-01 allocation.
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

vi.mock('../../src/services/emailService.js', () => ({
  sendBookingModification: vi.fn().mockResolvedValue(true),
  sendBookingConfirmation: vi.fn().mockResolvedValue(true),
  verifyTransporter: vi.fn()
}));

const PASSWORD = 'test-password-123';
const HIKER = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'hiker.rearrange@test.it',
  role: 'HIKER'
};
const OTHER_HIKER = {
  firstName: 'Marco',
  lastName: 'Bianchi',
  email: 'other.rearrange@test.it',
  role: 'HIKER'
};
const EMPLOYEE = {
  firstName: 'Test',
  lastName: 'Employee',
  email: 'employee.rearrange@test.it',
  role: 'EMPLOYEE'
};

let testApp;
let models;
let baseUrl;
let slot;
let tableA;
let tableB;
let outsideTable;

beforeAll(async () => {
  testApp = await startTestApp('mh-rearrange-tables-');
  ({ models, baseUrl } = testApp);

  const passwordHash = await testApp.hashPassword(PASSWORD);
  await models.User.create({ ...HIKER, passwordHash });
  await models.User.create({ ...OTHER_HIKER, passwordHash });
  await models.User.create({ ...EMPLOYEE, passwordHash });

  slot = await models.Slot.create({
    date: '2030-08-20',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 10,
    status: 'OPEN'
  });

  const otherSlot = await models.Slot.create({
    date: '2030-08-21',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 10,
    status: 'OPEN'
  });

  [tableA, tableB] = await models.DiningTable.bulkCreate([
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 4 }
  ]);
  [outsideTable] = await models.DiningTable.bulkCreate([
    { tableNumber: 9, seats: 4 }
  ]);

  await models.SlotTable.bulkCreate([
    { slotId: slot.id, tableId: tableA.id },
    { slotId: slot.id, tableId: tableB.id }
  ]);
  await models.SlotTable.bulkCreate([
    { slotId: otherSlot.id, tableId: outsideTable.id }
  ]);
});

beforeEach(async () => {
  await models.BookingTable.destroy({ where: {} });
  await models.Booking.destroy({ where: {} });
});

afterAll(async () => {
  await testApp.stop();
});

async function login(email) {
  return loginWithPassword(baseUrl, email, PASSWORD);
}

describe('PUT /api/bookings/:id/tables (MH-172)', () => {
  it('lets an employee manually reassign the tables of a booking', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });
    expect(created.status).toBe(201);

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      {
        tables: [
          { tableId: tableA.id, allocatedSeats: 2 },
          { tableId: tableB.id, allocatedSeats: 1 }
        ]
      }
    );

    expect(response.status).toBe(200);
    expect(response.data.numberOfPeople).toBe(3);
    expect(response.data.tables).toHaveLength(2);
    expect(response.data.tables).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tableNumber: 1, allocatedSeats: 2 }),
        expect.objectContaining({ tableNumber: 2, allocatedSeats: 1 })
      ])
    );
  });

  it('rejects when the allocated seats do not add up to the party size', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      { tables: [{ tableId: tableA.id, allocatedSeats: 2 }] }
    );

    expect(response.status).toBe(400);
    expect(response.data.error).toMatch(/party size/i);
  });

  it('rejects a table that does not belong to the slot', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      { tables: [{ tableId: outsideTable.id, allocatedSeats: 3 }] }
    );

    expect(response.status).toBe(400);
    expect(response.data.error).toMatch(/does not belong to this slot/i);
  });

  it('rejects a table without enough free seats once other bookings are considered', async () => {
    const hikerBrowser = await login(HIKER.email);
    const otherHikerBrowser = await login(OTHER_HIKER.email);

    const booking = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });
    const otherBooking = await otherHikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });
    expect(otherBooking.status).toBe(201);

    // Occupy the rest of tableB's seats with the other hiker's booking.
    await models.BookingTable.destroy({ where: { bookingId: otherBooking.data.id } });
    await models.BookingTable.create({
      bookingId: otherBooking.data.id,
      tableId: tableB.id,
      allocatedSeats: 3
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      `/api/bookings/${booking.data.id}/tables`,
      { tables: [{ tableId: tableB.id, allocatedSeats: 2 }] }
    );

    expect(response.status).toBe(409);
    expect(response.data.error).toMatch(/not enough free seats/i);
  });

  it('rejects a duplicate table in the request (400)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      {
        tables: [
          { tableId: tableA.id, allocatedSeats: 1 },
          { tableId: tableA.id, allocatedSeats: 2 }
        ]
      }
    );

    expect(response.status).toBe(400);
  });

  it('rejects an unauthenticated request (401)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });

    const browser = createApiBrowser(baseUrl);
    const response = await browser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      { tables: [{ tableId: tableA.id, allocatedSeats: 3 }] }
    );

    expect(response.status).toBe(401);
  });

  it('rejects a hiker (403)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 3
    });

    const response = await hikerBrowser(
      'PUT',
      `/api/bookings/${created.data.id}/tables`,
      { tables: [{ tableId: tableA.id, allocatedSeats: 3 }] }
    );

    expect(response.status).toBe(403);
  });

  it('returns 404 for a non-existent booking', async () => {
    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PUT',
      '/api/bookings/999999/tables',
      { tables: [{ tableId: tableA.id, allocatedSeats: 3 }] }
    );

    expect(response.status).toBe(404);
  });
});
