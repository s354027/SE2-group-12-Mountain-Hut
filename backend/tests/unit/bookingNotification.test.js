import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifyBookingConfirmed, notifyBookingModified, notifyBookingCancelled } from "../../src/services/bookingNotifications.js";

const { findByPk, sendBookingConfirmation, sendBookingModification, sendBookingCancellation } = vi.hoisted(() => ({
  findByPk: vi.fn(),
  sendBookingConfirmation: vi.fn(),
  sendBookingModification: vi.fn(),
  sendBookingCancellation: vi.fn(),
}));

vi.mock("../../src/db/index.js", () => ({
  models: {
    Booking: { findByPk },
  },
}));

vi.mock("../../src/services/emailService.js", () => ({
  sendBookingConfirmation,
  sendBookingModification,
  sendBookingCancellation,
}));

const BOOKING_ID = 1;
// Shared by every test: a booking for a hiker with an email on file,
// a slot and the fields the notification reads from it.
function bookingFixture(overrides = {}) {
  return {
    id: BOOKING_ID,
    hiker: { email: "test@test.local", firstName: "John", lastName: "Doe" },
    slot: { date: "2024-06-01", startTime: "10:00:00", duration: 60 },
    numberOfPeople: 2,
    allergyFlag: false,
    allergyDescription: null,
    dietaryRequirements: [],
    ...overrides,
  };
}

// The (email, name, bookingId, date, slotStart, slotEnd) prefix shared by
// every email call built from the fixture above.
const EMAIL_PREFIX = ["test@test.local", "John Doe", BOOKING_ID, "01/06/2024", "10:00", "11:00"];

describe("sendBookingNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendBookingConfirmation.mockResolvedValue(true);
    sendBookingModification.mockResolvedValue(true);
    sendBookingCancellation.mockResolvedValue(true);
  });

  it("throws when the booking is not found", async () => {
    findByPk.mockResolvedValueOnce(null);
    await expect(notifyBookingConfirmed(BOOKING_ID)).rejects.toThrow(
      `Booking ${BOOKING_ID} not found`,
    );
  });

  it("throws an error when the hiker has no email on file", async () => {
    findByPk.mockResolvedValueOnce({ id: BOOKING_ID, hiker: { email: null } });
    await expect(notifyBookingConfirmed(BOOKING_ID)).resolves.toBe(false);
  });

  it("calls sendBookingConfirmation with the correct parameters", async () => {
    findByPk.mockResolvedValueOnce(
      bookingFixture({ allergyFlag: true, allergyDescription: "Peanuts" }),
    );

    await expect(notifyBookingConfirmed(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingConfirmation).toHaveBeenCalledWith(
      ...EMAIL_PREFIX,
      2,
      "Peanuts (allergy)",
    );
  });

  it("calls sendBookingConfirmation with null allergyDescription when allergyFlag is false", async () => {
    findByPk.mockResolvedValueOnce(bookingFixture());

    await expect(notifyBookingConfirmed(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingConfirmation).toHaveBeenCalledWith(...EMAIL_PREFIX, 2, null);
  });

  it("includes the dietary requirements list in the email when present", async () => {
    findByPk.mockResolvedValueOnce(
      bookingFixture({
        dietaryRequirements: [
          { allergies: true, description: "1 vegan, peanut allergy" },
          { allergies: false, description: "1 vegetarian" },
        ],
      }),
    );

    await expect(notifyBookingConfirmed(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingConfirmation).toHaveBeenCalledWith(
      ...EMAIL_PREFIX,
      2,
      "1 vegan, peanut allergy (allergy), 1 vegetarian",
    );
  });

  it("combines the legacy allergy description with the dietary requirements list", async () => {
    findByPk.mockResolvedValueOnce(
      bookingFixture({
        allergyFlag: true,
        allergyDescription: "Peanuts",
        dietaryRequirements: [{ allergies: false, description: "2 vegetarians" }],
      }),
    );

    await expect(notifyBookingConfirmed(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingConfirmation).toHaveBeenCalledWith(
      ...EMAIL_PREFIX,
      2,
      "Peanuts (allergy), 2 vegetarians",
    );
  });

  it("sends modified bookings through the update email", async () => {
    findByPk.mockResolvedValueOnce(bookingFixture({ numberOfPeople: 3 }));

    await expect(notifyBookingModified(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingModification).toHaveBeenCalledWith(...EMAIL_PREFIX, 3, null, false);
    expect(sendBookingConfirmation).not.toHaveBeenCalled();
  });

  it("flags the update email as staff-made when notified by staff (MH-198)", async () => {
    findByPk.mockResolvedValueOnce(bookingFixture({ numberOfPeople: 3 }));

    await expect(notifyBookingModified(BOOKING_ID, true)).resolves.toBe(true);
    expect(sendBookingModification).toHaveBeenCalledWith(...EMAIL_PREFIX, 3, null, true);
  });

  it("sends cancelled bookings through the cancellation email (MH-198)", async () => {
    findByPk.mockResolvedValueOnce(bookingFixture());

    await expect(notifyBookingCancelled(BOOKING_ID)).resolves.toBe(true);
    expect(sendBookingCancellation).toHaveBeenCalledWith(...EMAIL_PREFIX, 2, null);
    expect(sendBookingConfirmation).not.toHaveBeenCalled();
    expect(sendBookingModification).not.toHaveBeenCalled();
  });

  it("skips the cancellation email when the hiker has no email on file (MH-198)", async () => {
    findByPk.mockResolvedValueOnce({ id: BOOKING_ID, hiker: { email: null } });

    await expect(notifyBookingCancelled(BOOKING_ID)).resolves.toBe(false);
    expect(sendBookingCancellation).not.toHaveBeenCalled();
  });
});
