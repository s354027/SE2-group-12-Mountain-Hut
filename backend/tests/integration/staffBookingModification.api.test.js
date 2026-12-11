// MH-168: integration tests for "PATCH /api/bookings/:id/staff", letting
// staff (MH-13) change a reservation's party size and dietary requirements,
// re-allocating tables via the MH-01 rules.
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
  email: 'hiker.staffmodify@test.it',
  phone: '333000111',
  role: 'HIKER'
};
const OTHER_HIKER = {
  firstName: 'Marco',
  lastName: 'Bianchi',
  email: 'other.staffmodify@test.it',
  role: 'HIKER'
};
const EMPLOYEE = {
  firstName: 'Test',
  lastName: 'Employee',
  email: 'employee.staffmodify@test.it',
  role: 'EMPLOYEE'
};

let testApp;
let sequelize;
let models;
let baseUrl;
let slot;
let smallCapacitySlot;

beforeAll(async () => {
  testApp = await startTestApp('mh-staff-modify-');
  ({ sequelize, models, baseUrl } = testApp);

  const passwordHash = await testApp.hashPassword(PASSWORD);
  await models.User.create({ ...HIKER, passwordHash });
  await models.User.create({ ...OTHER_HIKER, passwordHash });
  await models.User.create({ ...EMPLOYEE, passwordHash });

  slot = await models.Slot.create({
    date: '2030-08-20',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 8,
    status: 'OPEN'
  });

  smallCapacitySlot = await models.Slot.create({
    date: '2030-08-21',
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 2,
    status: 'OPEN'
  });

  const tables = await models.DiningTable.bulkCreate([
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 4 }
  ]);
  const smallTables = await models.DiningTable.bulkCreate([
    { tableNumber: 3, seats: 2 }
  ]);

  await models.SlotTable.bulkCreate(
    tables.map((table) => ({ slotId: slot.id, tableId: table.id }))
  );
  await models.SlotTable.bulkCreate(
    smallTables.map((table) => ({ slotId: smallCapacitySlot.id, tableId: table.id }))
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
  return loginWithPassword(baseUrl, email, PASSWORD);
}

describe('PATCH /api/bookings/:id/staff (MH-168)', () => {
  it('lets an employee change the party size, re-allocating tables', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });
    expect(created.status).toBe(201);

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { numberOfPeople: 5 }
    );

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      id: created.data.id,
      slotId: slot.id,
      numberOfPeople: 5,
      status: 'CONFIRMED'
    });
    const totalAllocated = response.data.tables.reduce(
      (sum, table) => sum + table.allocatedSeats,
      0
    );
    expect(totalAllocated).toBe(5);
  });

  it('lets an employee change allergy and dietary requirements without moving tables', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      {
        allergyFlag: true,
        allergyDescription: 'Peanuts',
        dietaryRequirements: [{ allergies: true, description: 'Peanuts' }]
      }
    );

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      numberOfPeople: 2,
      allergyFlag: true,
      allergyDescription: 'Peanuts',
      dietaryRequirements: [{ allergies: true, description: 'Peanuts' }]
    });
    expect(response.data.tables.map((table) => table.tableNumber)).toEqual(
      created.data.tables.map((table) => table.tableNumber)
    );
  });

  it('rejects when there is not enough capacity for the larger party', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: smallCapacitySlot.id,
      numberOfPeople: 2
    });
    expect(created.status).toBe(201);

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { numberOfPeople: 3 }
    );

    expect(response.status).toBe(409);
    expect(response.data.error).toMatch(/capacity/i);
  });

  it('rejects modifying a booking of a slot that has already started', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const startedSlot = await models.Slot.create({
      date: '2020-01-01',
      startTime: '12:00',
      duration: 90,
      meal: 'LUNCH',
      totalCapacity: 8,
      status: 'OPEN'
    });
    await models.Booking.update(
      { slotId: startedSlot.id },
      { where: { id: created.data.id } }
    );

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { numberOfPeople: 3 }
    );

    expect(response.status).toBe(409);
    expect(response.data.error).toBe('Slot has already started');
  });

  it('rejects an unauthenticated request (401)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const browser = createApiBrowser(baseUrl);
    const response = await browser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { numberOfPeople: 3 }
    );

    expect(response.status).toBe(401);
  });

  it('rejects a hiker (403)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const response = await hikerBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { numberOfPeople: 3 }
    );

    expect(response.status).toBe(403);
  });

  it('rejects a slotId field, which staff cannot change here (400)', async () => {
    const hikerBrowser = await login(HIKER.email);
    const created = await hikerBrowser('POST', '/api/bookings', {
      slotId: slot.id,
      numberOfPeople: 2
    });

    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      `/api/bookings/${created.data.id}/staff`,
      { slotId: smallCapacitySlot.id }
    );

    expect(response.status).toBe(400);
  });

  it('returns 404 for a non-existent booking', async () => {
    const employeeBrowser = await login(EMPLOYEE.email);
    const response = await employeeBrowser(
      'PATCH',
      '/api/bookings/999999/staff',
      { numberOfPeople: 3 }
    );

    expect(response.status).toBe(404);
  });
});
