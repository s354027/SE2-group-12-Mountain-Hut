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
