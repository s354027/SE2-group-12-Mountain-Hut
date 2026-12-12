// Shared hiker/staff accounts for the staff-booking integration test
// suites (MH-161/MH-168/MH-172), to avoid re-declaring the same four
// accounts in every file.
export const TEST_PASSWORD = 'test-password-123';

export async function createBookingTestUsers(models, hashPassword) {
  const passwordHash = await hashPassword(TEST_PASSWORD);

  const [hiker, otherHiker, employee, warden] = await Promise.all([
    models.User.create({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'hiker@test.it',
      phone: '333000111',
      role: 'HIKER',
      passwordHash
    }),
    models.User.create({
      firstName: 'Marco',
      lastName: 'Bianchi',
      email: 'other-hiker@test.it',
      role: 'HIKER',
      passwordHash
    }),
    models.User.create({
      firstName: 'Test',
      lastName: 'Employee',
      email: 'employee@test.it',
      role: 'EMPLOYEE',
      passwordHash
    }),
    models.User.create({
      firstName: 'Test',
      lastName: 'Warden',
      email: 'warden@test.it',
      role: 'WARDEN',
      passwordHash
    })
  ]);

  return { hiker, otherHiker, employee, warden };
}

/**
 * Creates an active booking through the public API, as a browser already
 * logged in as a hiker, and returns the created booking's data.
 */
export async function createActiveBooking(hikerBrowser, payload) {
  const response = await hikerBrowser('POST', '/api/bookings', payload);
  return response.data;
}

/**
 * Creates an open lunch slot together with its dining tables, assigned to
 * it via SlotTable, as used by the staff-booking integration test suites.
 */
export async function createSlotWithTables(models, { date, totalCapacity, tableSeats, startTableNumber = 1 }) {
  const slot = await models.Slot.create({
    date,
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity,
    status: 'OPEN'
  });

  const tables = await models.DiningTable.bulkCreate(
    tableSeats.map((seats, index) => ({ tableNumber: startTableNumber + index, seats }))
  );

  await models.SlotTable.bulkCreate(
    tables.map((table) => ({ slotId: slot.id, tableId: table.id }))
  );

  return { slot, tables };
}
