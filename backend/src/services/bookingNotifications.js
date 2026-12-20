import { models } from '../db/index.js';
import { sendBookingConfirmation, sendBookingModification, sendBookingCancellation } from './emailService.js';

function formatDateForEmail(isoDate) {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function formatTimeForEmail(time) {
  return time.slice(0, 5); // "HH:MM:SS" -> "HH:MM"
}

function addMinutesToTime(time, minutesToAdd) {
  const [hours, minutes] = time.split(':').map(Number);
  const total = hours * 60 + minutes + minutesToAdd;
  const endHours = String(Math.floor((total % (24 * 60)) / 60)).padStart(2, '0');
  const endMinutes = String(total % 60).padStart(2, '0');
  return `${endHours}:${endMinutes}`;
}

/**
 * Sends an email with the details of an already-saved booking.
 * Meant to be called after the booking and its assigned tables are persisted.
 *
 * @param {number} bookingId
 * @param {Function} sendEmail
 * @param {Array} extraArgs Extra arguments appended after the shared booking details (e.g. modifiedByStaff).
 * @returns {Promise<boolean>} true if the email was sent, false if it was skipped (e.g. no email on file)
 */
async function notifyBooking(bookingId, sendEmail, extraArgs = []) {
  const { Booking, User, Slot } = models;

  const booking = await Booking.findByPk(bookingId, {
    include: [
      { model: User, as: 'hiker' },
      { model: Slot, as: 'slot' }
    ]
  });

  if (!booking) {
    throw new Error(`Booking ${bookingId} not found`);
  }

  const { hiker, slot } = booking;

  if (!hiker?.email) {
    console.warn(`Booking ${bookingId}: hiker has no email on file, notification email skipped`);
    return false;
  }

  const slotStart = formatTimeForEmail(slot.startTime);

  // Combine the legacy single allergy description with the new
  // per-subset dietary requirements list (MH-05 improvement) into
  // the single free-text field the confirmation email displays,
  // flagging entries that need allergy care.
  const requirements = [
    ...(booking.allergyFlag && booking.allergyDescription ? [`${booking.allergyDescription} (allergy)`] : []),
    ...(booking.dietaryRequirements ?? []).map(
      requirement => requirement.allergies ? `${requirement.description} (allergy)` : requirement.description
    )
  ];

  return sendEmail(
    hiker.email,
    `${hiker.firstName} ${hiker.lastName}`,
    booking.id,
    formatDateForEmail(slot.date),
    slotStart,
    addMinutesToTime(slotStart, slot.duration),
    booking.numberOfPeople,
    requirements.length > 0 ? requirements.join(", ") : null,
    ...extraArgs
  );
}

export function notifyBookingConfirmed(bookingId) {
  return notifyBooking(bookingId, sendBookingConfirmation);
}

export function notifyBookingModified(bookingId, modifiedByStaff = false) {
  return notifyBooking(bookingId, sendBookingModification, [modifiedByStaff]);
}

/**
 * Notifies the hiker that staff cancelled their booking (MH-15/MH-198).
 * Cancellation is staff-only in this app, so there is only one email.
 */
export function notifyBookingCancelled(bookingId) {
  return notifyBooking(bookingId, sendBookingCancellation);
}
