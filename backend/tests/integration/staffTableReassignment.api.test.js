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
import { login as loginWithPassword, expectRoleRestricted } from '../helpers/apiBrowser.js';
import { startTestApp } from '../helpers/testApp.js';
import { createBookingTestUsers, createActiveBooking, createSlotWithTables, TEST_PASSWORD } from '../helpers/bookingFixtures.js';

vi.mock('../../src/services/emailService.js', () => ({
  sendBookingModification: vi.fn().mockResolvedValue(true),
  sendBookingConfirmation: vi.fn().mockResolvedValue(true),
  verifyTransporter: vi.fn()
}));

const { sendBookingModification } = await import('../../src/services/emailService.js');

let testApp;
let models;
let baseUrl;
let hiker;
let otherHiker;
let employee;
let warden;
let slot;
let tableA;
let tableB;
let outsideTable;

beforeAll(async () => {
  testApp = await startTestApp('mh-rearrange-tables-');
  ({ models, baseUrl } = testApp);

  ({ hiker, otherHiker, employee, warden } = await createBookingTestUsers(models, testApp.hashPassword));

  ({ slot, tables: [tableA, tableB] } = await createSlotWithTables(models, {
    date: '2030-08-20',
    totalCapacity: 10,
    tableSeats: [4, 4]
  }));

  ({ tables: [outsideTable] } = await createSlotWithTables(models, {
    date: '2030-08-21',
    totalCapacity: 10,
    tableSeats: [4],
    startTableNumber: 9
  }));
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

async function putTablesAsStaff(bookingId, body) {
  const employeeBrowser = await login(employee.email);
  return employeeBrowser('PUT', `/api/bookings/${bookingId}/tables`, body);
}

describe('PUT /api/bookings/:id/tables (MH-172)', () => {
  it('lets an employee manually reassign the tables of a booking', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    const response = await putTablesAsStaff(created.id, {
      tables: [
        { tableId: tableA.id, allocatedSeats: 2 },
        { tableId: tableB.id, allocatedSeats: 1 }
      ]
    });

    expect(response.status).toBe(200);
    expect(response.data.numberOfPeople).toBe(3);
    expect(response.data.tables).toHaveLength(2);
    expect(response.data.tables).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tableNumber: 1, allocatedSeats: 2 }),
        expect.objectContaining({ tableNumber: 2, allocatedSeats: 1 })
      ])
    );
    // MH-203: the booking is flagged as staff-modified.
    expect(response.data.modifiedByStaffAt).not.toBeNull();

    // MH-198: the hiker is notified of the staff-made change.
    expect(sendBookingModification).toHaveBeenCalledWith(
      hiker.email,
      `${hiker.firstName} ${hiker.lastName}`,
      created.id,
      '20/08/2030',
      '12:00',
      '13:30',
      3,
      null,
      true,
    );
  });

  it('lets a warden perform the same table reassignment (MH-195)', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    const wardenBrowser = await login(warden.email);
    const response = await wardenBrowser('PUT', `/api/bookings/${created.id}/tables`, {
      tables: [{ tableId: tableA.id, allocatedSeats: 3 }]
    });

    expect(response.status).toBe(200);
    expect(response.data.tables).toEqual([
      expect.objectContaining({ tableNumber: 1, allocatedSeats: 3 })
    ]);
  });

  it('rejects when the allocated seats do not add up to the party size', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    const response = await putTablesAsStaff(created.id, {
      tables: [{ tableId: tableA.id, allocatedSeats: 2 }]
    });

    expect(response.status).toBe(400);
    expect(response.data.error).toMatch(/party size/i);
  });

  it('rejects a table that does not belong to the slot', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    const response = await putTablesAsStaff(created.id, {
      tables: [{ tableId: outsideTable.id, allocatedSeats: 3 }]
    });

    expect(response.status).toBe(400);
    expect(response.data.error).toMatch(/does not belong to this slot/i);
  });

  it('rejects a table without enough free seats once other bookings are considered', async () => {
    const hikerBrowser = await login(hiker.email);
    const otherHikerBrowser = await login(otherHiker.email);

    const booking = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 2 });
    const otherBooking = await createActiveBooking(otherHikerBrowser, { slotId: slot.id, numberOfPeople: 2 });

    // Occupy the rest of tableB's seats with the other hiker's booking.
    await models.BookingTable.destroy({ where: { bookingId: otherBooking.id } });
    await models.BookingTable.create({
      bookingId: otherBooking.id,
      tableId: tableB.id,
      allocatedSeats: 3
    });

    const response = await putTablesAsStaff(booking.id, {
      tables: [{ tableId: tableB.id, allocatedSeats: 2 }]
    });

    expect(response.status).toBe(409);
    expect(response.data.error).toMatch(/not enough free seats/i);
  });

  it('rejects a duplicate table in the request (400)', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    const response = await putTablesAsStaff(created.id, {
      tables: [
        { tableId: tableA.id, allocatedSeats: 1 },
        { tableId: tableA.id, allocatedSeats: 2 }
      ]
    });

    expect(response.status).toBe(400);
  });

  it('rejects an unauthenticated request and a hiker (401/403)', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 3 });

    await expectRoleRestricted({
      baseUrl,
      deniedBrowser: hikerBrowser,
      method: 'PUT',
      path: `/api/bookings/${created.id}/tables`,
      body: { tables: [{ tableId: tableA.id, allocatedSeats: 3 }] }
    });
  });

  it('returns 404 for a non-existent booking', async () => {
    const response = await putTablesAsStaff(999999, {
      tables: [{ tableId: tableA.id, allocatedSeats: 3 }]
    });

    expect(response.status).toBe(404);
  });
});
