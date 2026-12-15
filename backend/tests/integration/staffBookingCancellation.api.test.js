// MH-198: integration tests for the staff cancellation email, sent through
// PATCH /api/bookings/:id/cancel when a warden cancels a hiker's booking
// (MH-15), as opposed to a hiker cancelling their own booking.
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
  sendBookingConfirmation: vi.fn().mockResolvedValue(true),
  sendBookingCancellation: vi.fn().mockResolvedValue(true),
  verifyTransporter: vi.fn()
}));

const { sendBookingCancellation } = await import('../../src/services/emailService.js');

let testApp;
let models;
let baseUrl;
let hiker;
let warden;
let slot;

beforeAll(async () => {
  testApp = await startTestApp('mh-staff-cancel-');
  ({ models, baseUrl } = testApp);

  ({ hiker, warden } = await createBookingTestUsers(models, testApp.hashPassword));

  ({ slot } = await createSlotWithTables(models, {
    date: '2030-08-20',
    totalCapacity: 8,
    tableSeats: [4, 4]
  }));
});

beforeEach(async () => {
  sendBookingCancellation.mockClear();
  await models.BookingTable.destroy({ where: {} });
  await models.Booking.destroy({ where: {} });
});

afterAll(async () => {
  await testApp.stop();
});

async function login(email) {
  return loginWithPassword(baseUrl, email, TEST_PASSWORD);
}

async function cancelAsWarden(bookingId) {
  const wardenBrowser = await login(warden.email);
  return wardenBrowser('PATCH', `/api/bookings/${bookingId}/cancel`);
}

describe('PATCH /api/bookings/:id/cancel - staff cancellation email (MH-198)', () => {
  it('sends the "cancelled by the hut" email to the hiker', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 2 });

    const response = await cancelAsWarden(created.id);

    expect(response.status).toBe(200);
    expect(response.data.status).toBe('CANCELLED');
    // MH-203: cancellation does not flag the booking as staff-modified.
    expect(response.data.modifiedByStaffAt).toBeFalsy();
    expect(sendBookingCancellation).toHaveBeenCalledWith(
      hiker.email,
      `${hiker.firstName} ${hiker.lastName}`,
      created.id,
      '20/08/2030',
      '12:00',
      '13:30',
      2,
      null,
    );
  });

  it('cancels the booking even when the notification email fails', async () => {
    sendBookingCancellation.mockRejectedValueOnce(new Error('SMTP unavailable'));
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 2 });

    const response = await cancelAsWarden(created.id);

    expect(response.status).toBe(200);
    expect(response.data.status).toBe('CANCELLED');
  });

  it('rejects an unauthenticated request and a hiker (401/403)', async () => {
    const hikerBrowser = await login(hiker.email);
    const created = await createActiveBooking(hikerBrowser, { slotId: slot.id, numberOfPeople: 2 });

    await expectRoleRestricted({
      baseUrl,
      deniedBrowser: hikerBrowser,
      method: 'PATCH',
      path: `/api/bookings/${created.id}/cancel`,
    });
    expect(sendBookingCancellation).not.toHaveBeenCalled();
  });

  it('returns 404 for a non-existent booking', async () => {
    const response = await cancelAsWarden(999999);

    expect(response.status).toBe(404);
    expect(sendBookingCancellation).not.toHaveBeenCalled();
  });
});
