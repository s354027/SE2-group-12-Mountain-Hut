import { Op, Transaction } from "sequelize";
import { sequelize, models } from "../db/index.js";
import { findFreeTables } from "./tableAvailability.js";
import { splitParty } from "./partySplit.js";
import {
  generateRandomPassword,
  generateResetToken,
  hashPassword,
} from "./authService.js";

export class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "BookingError";
    this.status = status;
  }
}

/**
 * Creates a booking and assigns tables to the hiker.
 *
 * @param {Object} data
 * @returns {Promise<Object>} Created booking details
 */

/* in order to avoid concurrent bookings: */
const MAX_BUSY_RETRIES = 4;
const BASE_RETRY_DELAY_MS = 25;

function isSqliteBusy(error) {
  return (
    error?.original?.code === "SQLITE_BUSY" ||
    error?.parent?.code === "SQLITE_BUSY" ||
    error?.code === "SQLITE_BUSY"
  );
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms)); // wait a delay before you can retry to book a table
}

async function runBookingTransaction(callback) {
  for (let attempt = 0; attempt <= MAX_BUSY_RETRIES; attempt++) {
    try {
      return await sequelize.transaction(
        { type: Transaction.TYPES.IMMEDIATE },
        callback,
      );
    } catch (error) {
      if (!isSqliteBusy(error)) {
        throw error;
      }

      if (attempt === MAX_BUSY_RETRIES) {
        throw new BookingError(503, "Booking service temporarily busy");
      }

      const delayMs = BASE_RETRY_DELAY_MS * 2 ** attempt;

      await delay(delayMs);
    }
  }
}

const ACTIVE_STATUSES = ["PENDING", "CONFIRMED"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

// Shared by every booking DTO that includes the tables assigned to it.
function mapBookedTables(tables) {
  return (tables ?? []).map((table) => ({
    id: table.id,
    tableNumber: table.tableNumber,
    seats: table.seats,
    allocatedSeats: table.BookingTable?.allocatedSeats,
  }));
}

/**
 * Checks a slot's remaining capacity against the active bookings it already
 * has (MH-01), optionally ignoring one booking (the one being modified).
 */
async function assertSlotCapacity(
  transaction,
  { slot, numberOfPeople, excludeBookingId },
) {
  const { Booking } = models;

  const where = {
    slotId: slot.id,
    status: { [Op.in]: ACTIVE_STATUSES },
  };

  if (Number.isSafeInteger(excludeBookingId)) {
    where.id = { [Op.ne]: excludeBookingId };
  }

  const bookedSeats = await Booking.sum("numberOfPeople", {
    where,
    transaction,
  });

  const remainingCapacity = slot.totalCapacity - (bookedSeats ?? 0);

  if (numberOfPeople > remainingCapacity) {
    throw new BookingError(409, "Insufficient slot capacity");
  }
}

/**
 * Finds free tables for a slot and splits the party across them (MH-01),
 * validating that the allocation covers every seat exactly.
 */
async function allocateTables(
  transaction,
  { slotId, numberOfPeople, excludeBookingId },
) {
  const freeTables = await findFreeTables(slotId, {
    transaction,
    excludeBookingId,
  });

  const allocatedTables = splitParty(numberOfPeople, freeTables);

  if (!allocatedTables || allocatedTables.length === 0) {
    throw new BookingError(409, "Not enough available table seats");
  }

  const allocatedSeats = allocatedTables.reduce(
    (sum, table) => sum + table.allocatedSeats,
    0,
  );

  if (
    allocatedSeats !== numberOfPeople ||
    allocatedTables.some(
      (table) =>
        !Number.isSafeInteger(table.allocatedSeats) || table.allocatedSeats < 1,
    )
  ) {
    throw new Error("Invalid table allocation");
  }

  return allocatedTables;
}

/**
 * Persists a table allocation for a booking, replacing any previous one
 * when the booking already had tables assigned.
 */
async function saveBookingTables(
  transaction,
  bookingId,
  allocatedTables,
  { replace = false } = {},
) {
  const { BookingTable } = models;

  if (replace) {
    await BookingTable.destroy({ where: { bookingId }, transaction });
  }

  await BookingTable.bulkCreate(
    allocatedTables.map((table) => ({
      bookingId,
      tableId: table.id,
      allocatedSeats: table.allocatedSeats,
    })),
    { transaction, validate: true },
  );
}

/**
 * Reloads a booking with its slot and table allocation, shaped as the
 * DTO returned by every booking-modification flow.
 */
async function loadBookingDto(transaction, bookingId) {
  const { Booking, DiningTable, Slot } = models;

  const booking = await Booking.findByPk(bookingId, {
    include: [
      {
        model: Slot,
        as: "slot",
        attributes: [
          "id",
          "date",
          "startTime",
          "duration",
          "meal",
          "totalCapacity",
          "status",
        ],
      },
      {
        model: DiningTable,
        as: "tables",
        through: {
          attributes: ["allocatedSeats"],
        },
      },
    ],
    transaction,
  });

  return {
    id: booking.id,
    hikerId: booking.hikerId,
    slotId: booking.slotId,
    numberOfPeople: booking.numberOfPeople,
    status: booking.status,
    allergyFlag: booking.allergyFlag,
    allergyDescription: booking.allergyDescription,
    dietaryRequirements: booking.dietaryRequirements,
    modifiedByStaffAt: booking.modifiedByStaffAt,
    slot: booking.slot,
    tables: mapBookedTables(booking.tables),
  };
}

/**
 * Validates the booking details shared by every booking flow
 * (party size, slot, allergy flag and MH-05 party requirements).
 *
 * @returns {Array<{allergies: boolean, description: string}>} cleaned requirements
 */
function validateBookingDetails({
  slotId,
  numberOfPeople,
  allergyFlag,
  allergyDescription,
  dietaryRequirements,
}) {
  if (!Number.isSafeInteger(numberOfPeople) || numberOfPeople < 1) {
    throw new BookingError(400, "Invalid party size");
  }

  if (!Number.isSafeInteger(slotId) || slotId < 1) {
    throw new BookingError(400, "Invalid slot ID");
  }

  if (typeof allergyFlag !== "boolean") {
    throw new BookingError(400, "Invalid allergy flag");
  }

  if (
    allergyFlag &&
    (typeof allergyDescription !== "string" || !allergyDescription.trim())
  ) {
    throw new BookingError(400, "Allergy description is required");
  }

  if (!Array.isArray(dietaryRequirements)) {
    throw new BookingError(400, "dietaryRequirements must be an array");
  }

  if (
    dietaryRequirements.some(
      (requirement) =>
        !requirement ||
        typeof requirement !== "object" ||
        Array.isArray(requirement),
    )
  ) {
    throw new BookingError(400, "Each dietary requirement must be an object");
  }

  if (
    dietaryRequirements.some(
      (requirement) => typeof requirement.allergies !== "boolean",
    )
  ) {
    throw new BookingError(
      400,
      "Each dietary requirement must have an allergies boolean",
    );
  }

  if (
    dietaryRequirements.some(
      (requirement) =>
        typeof requirement.description !== "string" ||
        !requirement.description.trim(),
    )
  ) {
    throw new BookingError(
      400,
      "Each dietary requirement must have a non-empty description",
    );
  }

  return dietaryRequirements.map((requirement) => ({
    allergies: requirement.allergies,
    description: requirement.description.trim(),
  }));
}

/**
 * Loads the slot and checks that it can be booked.
 */
async function findOpenSlot(slotId, transaction) {
  const { Slot } = models;

  const slot = await Slot.findByPk(slotId, { transaction });

  if (!slot) {
    throw new BookingError(404, "Slot not found");
  }

  if (slot.status !== "OPEN") {
    throw new BookingError(409, "Slot is not available");
  }

  return slot;
}

function getSlotStart(slot) {
  return new Date(`${slot.date}T${slot.startTime}`);
}

/**
 * Applies the MH-01 rules (one booking per slot, capacity, table assignment)
 * and saves the booking with its allocated seats.
 * Must run inside a booking transaction.
 */
async function allocateAndCreateBooking(
  transaction,
  {
    hikerId,
    slot,
    numberOfPeople,
    allergyFlag,
    allergyDescription,
    dietaryRequirements,
  },
) {
  const { Booking } = models;
  const slotId = slot.id;

  // 1. Verify that the hiker does not already have an active booking for this slot
  const existingBooking = await Booking.findOne({
    where: {
      hikerId,
      slotId,
      status: {
        [Op.in]: ACTIVE_STATUSES,
      },
    },
    transaction,
  });

  if (existingBooking) {
    throw new BookingError(409, "Hiker already has a booking for this slot");
  }

  // 2. Verify overall slot capacity
  await assertSlotCapacity(transaction, { slot, numberOfPeople });

  // 3-4. Retrieve available tables and calculate optimal table allocation
  const allocatedTables = await allocateTables(transaction, {
    slotId,
    numberOfPeople,
  });

  // 5. Create the booking
  const booking = await Booking.create(
    {
      hikerId,
      slotId,
      numberOfPeople,
      status: "CONFIRMED",
      allergyFlag,
      allergyDescription: allergyFlag ? allergyDescription.trim() : null,
      dietaryRequirements,
    },
    { transaction },
  );

  // 6. Save the allocated seats for each table
  await saveBookingTables(transaction, booking.id, allocatedTables);

  // 7. Return the created booking
  return {
    id: booking.id,
    hikerId: booking.hikerId,
    slotId: booking.slotId,
    numberOfPeople: booking.numberOfPeople,
    status: booking.status,
    dietaryRequirements: booking.dietaryRequirements,
    tables: allocatedTables.map((table) => ({
      id: table.id,
      tableNumber: table.tableNumber,
      allocatedSeats: table.allocatedSeats,
    })),
  };
}

export async function createBookingForHiker({
  hikerId,
  slotId,
  numberOfPeople,
  allergyFlag = false,
  allergyDescription = null,
  dietaryRequirements = [],
}) {
  const { User } = models;

  // Basic input validation
  const cleanedDietaryRequirements = validateBookingDetails({
    slotId,
    numberOfPeople,
    allergyFlag,
    allergyDescription,
    dietaryRequirements,
  });

  // All database operations belong to one transaction
  return runBookingTransaction(async (transaction) => {
    // 1. Verify the hiker
    const hiker = await User.findByPk(hikerId, {
      transaction,
    });

    if (!hiker || hiker.role !== "HIKER") {
      throw new BookingError(403, "Invalid hiker");
    }

    // 2. Verify the slot
    const slot = await findOpenSlot(slotId, transaction);

    // 3. Verify booking deadline:
    // hikers can book only until 2 hours before the slot starts
    const slotStart = getSlotStart(slot);
    const twoHoursMs = 2 * 60 * 60 * 1000;

    if (
      Number.isNaN(slotStart.getTime()) ||
      slotStart.getTime() - Date.now() < twoHoursMs
    ) {
      throw new BookingError(409, "Booking deadline has passed");
    }

    // 4. Capacity check, table assignment and creation (MH-01 rules)
    return allocateAndCreateBooking(transaction, {
      hikerId,
      slot,
      numberOfPeople,
      allergyFlag,
      allergyDescription,
      dietaryRequirements: cleanedDietaryRequirements,
    });
  });
}

function optionalTrimmedString(value, fieldName) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== "string") {
    throw new BookingError(400, `${fieldName} must be a string`);
  }

  return value.trim() || null;
}

function requiredTrimmedString(value, fieldName) {
  if (typeof value !== "string" || !value.trim()) {
    throw new BookingError(400, `${fieldName} is required`);
  }

  return value.trim();
}

/**
 * Validates the hiker part of a staff booking request (MH-07).
 *
 * Supported modes:
 * - EXISTING: { mode, id } hiker already registered in the system
 * - FULL:     { mode, firstName, lastName, email, phone, notes?, emergencyContact? }
 *             creates a regular hiker profile with a random password
 * - QUICK:    { mode, firstName, lastName?, phone? }
 *             creates a temporary hiker that cannot log in
 */
function validateStaffHiker(hiker) {
  if (!hiker || typeof hiker !== "object" || Array.isArray(hiker)) {
    throw new BookingError(400, "Hiker information is required");
  }

  switch (hiker.mode) {
    case "EXISTING": {
      if (!Number.isSafeInteger(hiker.id) || hiker.id < 1) {
        throw new BookingError(400, "Invalid hiker ID");
      }
      return { mode: "EXISTING", id: hiker.id };
    }

    case "FULL": {
      const email = requiredTrimmedString(hiker.email, "Email").toLowerCase();

      if (!EMAIL_REGEX.test(email)) {
        throw new BookingError(400, "Invalid email format");
      }

      return {
        mode: "FULL",
        firstName: requiredTrimmedString(hiker.firstName, "First name"),
        lastName: requiredTrimmedString(hiker.lastName, "Last name"),
        email,
        phone: requiredTrimmedString(hiker.phone, "Mobile number"),
        notes: optionalTrimmedString(hiker.notes, "Notes"),
        emergencyContact: optionalTrimmedString(
          hiker.emergencyContact,
          "Emergency contact",
        ),
      };
    }

    case "QUICK": {
      return {
        mode: "QUICK",
        firstName: requiredTrimmedString(hiker.firstName, "Name"),
        lastName: optionalTrimmedString(hiker.lastName, "Last name") ?? "",
        phone: optionalTrimmedString(hiker.phone, "Phone"),
      };
    }

    default:
      throw new BookingError(400, "Hiker mode must be EXISTING, FULL or QUICK");
  }
}

/**
 * Finds or creates the hiker of a staff booking, inside the booking
 * transaction so that a refused booking never leaves an orphan profile.
 */
async function resolveStaffHiker(hikerData, transaction) {
  const { User } = models;

  if (hikerData.mode === "EXISTING") {
    const hiker = await User.findByPk(hikerData.id, { transaction });

    if (!hiker || hiker.role !== "HIKER") {
      throw new BookingError(404, "Hiker not found");
    }

    return { hiker, generatedPassword: null };
  }

  if (hikerData.mode === "FULL") {
    const existingUser = await User.findOne({
      where: { email: hikerData.email },
      transaction,
    });

    if (existingUser) {
      throw new BookingError(
        409,
        "A user with this email is already registered",
      );
    }

    // Random password communicated to the hiker (e.g. verbally),
    // to be changed at the next login
    const generatedPassword = generateRandomPassword();

    const hiker = await User.create(
      {
        firstName: hikerData.firstName,
        lastName: hikerData.lastName,
        email: hikerData.email,
        phone: hikerData.phone,
        notes: hikerData.notes,
        emergencyContact: hikerData.emergencyContact,
        passwordHash: await hashPassword(generatedPassword),
        mustChangePassword: true,
        isTemporary: false,
        role: "HIKER",
      },
      { transaction },
    );

    return { hiker, generatedPassword };
  }

  // QUICK: temporary hiker, not entitled to log in.
  // The password hash is derived from a random value nobody knows.
  const hiker = await User.create(
    {
      firstName: hikerData.firstName,
      lastName: hikerData.lastName,
      email: null,
      phone: hikerData.phone,
      passwordHash: await hashPassword(generateResetToken()),
      isTemporary: true,
      mustChangePassword: false,
      role: "HIKER",
    },
    { transaction },
  );

  return { hiker, generatedPassword: null };
}

/**
 * Creates a booking entered by an employee on behalf of a hiker (MH-07),
 * e.g. for reservations received by phone, message or in person.
 *
 * The only time constraint is that the booking cannot be made after
 * the beginning of the time slot. All MH-01 rules still apply.
 *
 * @returns {Promise<{booking: Object, hiker: Object, generatedPassword: string|null}>}
 */
export async function createBookingByStaff({
  hiker,
  slotId,
  numberOfPeople,
  allergyFlag = false,
  allergyDescription = null,
  dietaryRequirements = [],
}) {
  const hikerData = validateStaffHiker(hiker);

  const cleanedDietaryRequirements = validateBookingDetails({
    slotId,
    numberOfPeople,
    allergyFlag,
    allergyDescription,
    dietaryRequirements,
  });

  return runBookingTransaction(async (transaction) => {
    // 1. Verify the slot
    const slot = await findOpenSlot(slotId, transaction);

    // 2. Employee-made reservations cannot be made
    // after the beginning of the time slot
    const slotStart = getSlotStart(slot);

    if (
      Number.isNaN(slotStart.getTime()) ||
      Date.now() >= slotStart.getTime()
    ) {
      throw new BookingError(409, "Slot has already started");
    }

    // 3. Find or create the hiker
    const { hiker: bookingHiker, generatedPassword } = await resolveStaffHiker(
      hikerData,
      transaction,
    );

    // 4. Capacity check, table assignment and creation (MH-01 rules)
    const booking = await allocateAndCreateBooking(transaction, {
      hikerId: bookingHiker.id,
      slot,
      numberOfPeople,
      allergyFlag,
      allergyDescription,
      dietaryRequirements: cleanedDietaryRequirements,
    });

    return {
      booking,
      hiker: {
        id: bookingHiker.id,
        firstName: bookingHiker.firstName,
        lastName: bookingHiker.lastName,
        email: bookingHiker.email,
        phone: bookingHiker.phone,
        isTemporary: bookingHiker.isTemporary,
      },
      generatedPassword,
    };
  });
}

export async function cancelBooking({ bookingId, hikerId }) {
  const { Booking } = models;

  if (!Number.isSafeInteger(bookingId) || bookingId < 1) {
    throw new BookingError(400, "Invalid booking ID");
  }

  const booking = await Booking.findByPk(bookingId);

  if (!booking) {
    throw new BookingError(404, "Booking not found");
  }

  if (hikerId != null && Number(booking.hikerId) !== Number(hikerId)) {
    throw new BookingError(403, "Cannot cancel another hiker booking");
  }

  if (!ACTIVE_STATUSES.includes(booking.status)) {
    // can be cancelled only if it is pending or confirmed
    throw new BookingError(409, "Booking is not active");
  }

  await booking.update({ status: "CANCELLED" });

  return {
    id: booking.id,
    hikerId: booking.hikerId,
    slotId: booking.slotId,
    numberOfPeople: booking.numberOfPeople,
    status: booking.status,
  };
}

// Only the modified booking is reallocated; existing bookings keep their current table assignments.
export async function modifyBookingForHiker({
  bookingId,
  hikerId,
  slotId,
  numberOfPeople,
  allergyFlag,
  allergyDescription,
  dietaryRequirements,
}) {
  const { Booking, Slot } = models;
  const normalizedHikerId = Number(hikerId);

  if (!Number.isSafeInteger(bookingId) || bookingId < 1) {
    throw new BookingError(400, "Invalid booking ID");
  }

  return runBookingTransaction(async (transaction) => {
    // 1. Load the booking
    const booking = await Booking.findByPk(bookingId, { transaction });

    if (!booking) {
      throw new BookingError(404, "Booking not found");
    }

    // 2. A hiker can modify only their own booking
    if (booking.hikerId !== normalizedHikerId) {
      throw new BookingError(403, "Cannot modify another hiker booking");
    }

    if (!ACTIVE_STATUSES.includes(booking.status)) {
      throw new BookingError(409, "Booking is not active");
    }

    // PATCH semantics: omitted fields keep their current value.
    const finalSlotId = slotId === undefined ? booking.slotId : slotId;

    const finalNumberOfPeople =
      numberOfPeople === undefined ? booking.numberOfPeople : numberOfPeople;

    const finalAllergyFlag =
      allergyFlag === undefined ? booking.allergyFlag : allergyFlag;

    const finalAllergyDescription =
      allergyDescription === undefined
        ? booking.allergyDescription
        : allergyDescription;

    const finalDietaryRequirements =
      dietaryRequirements === undefined
        ? booking.dietaryRequirements
        : dietaryRequirements;

    // 3. Validate the final state of the booking
    const cleanedDietaryRequirements = validateBookingDetails({
      slotId: finalSlotId,
      numberOfPeople: finalNumberOfPeople,
      allergyFlag: finalAllergyFlag,
      allergyDescription: finalAllergyDescription,
      dietaryRequirements: finalDietaryRequirements,
    });

    // The 48-hour rule is measured from the slot of the
    // reservation that is being modified (the source slot).
    const currentSlot = await Slot.findByPk(booking.slotId, { transaction });
    if (!currentSlot) {
      throw new BookingError(404, "Slot not found");
    }
    const currentSlotStart = getSlotStart(currentSlot);
    const fortyEightHoursMs = 48 * 60 * 60 * 1000;

    if (
      Number.isNaN(currentSlotStart.getTime()) ||
      currentSlotStart.getTime() - Date.now() < fortyEightHoursMs
    ) {
      throw new BookingError(409, "Booking deadline has passed");
    }

    const allocationChanged =
      finalSlotId !== booking.slotId ||
      finalNumberOfPeople !== booking.numberOfPeople;

    /*
     * If only requirements changed, don't touch the
     * table allocation.
     */
    if (allocationChanged) {
      // Moving to another slot must also respect the
      // 2-hour creation deadline of the target slot.
      const targetSlot = await findOpenSlot(finalSlotId, transaction);
      const targetSlotStart = getSlotStart(targetSlot);
      const twoHoursMs = 2 * 60 * 60 * 1000;

      if (
        Number.isNaN(targetSlotStart.getTime()) ||
        targetSlotStart.getTime() - Date.now() < twoHoursMs
      ) {
        throw new BookingError(409, "Booking deadline has passed");
      }

      // 5. The hiker cannot end up with two active
      // bookings for the same slot.
      const existingBooking = await Booking.findOne({
        where: {
          id: {
            [Op.ne]: booking.id,
          },
          hikerId,
          slotId: finalSlotId,
          status: {
            [Op.in]: ACTIVE_STATUSES,
          },
        },
        transaction,
      });

      if (existingBooking) {
        throw new BookingError(
          409,
          "Hiker already has a booking for this slot",
        );
      }

      // 6. Check slot capacity, ignoring the booking
      // currently being modified.
      await assertSlotCapacity(transaction, {
        slot: targetSlot,
        numberOfPeople: finalNumberOfPeople,
        excludeBookingId: booking.id,
      });

      // 7-8. Find free tables while ignoring the old allocation of this
      // booking, and calculate the new one.
      const allocatedTables = await allocateTables(transaction, {
        slotId: finalSlotId,
        numberOfPeople: finalNumberOfPeople,
        excludeBookingId: booking.id,
      });

      // 9. Replace the old allocation with the new one.
      await saveBookingTables(transaction, booking.id, allocatedTables, {
        replace: true,
      });
    }

    // 10. Update booking data
    await booking.update(
      {
        slotId: finalSlotId,
        numberOfPeople: finalNumberOfPeople,
        allergyFlag: finalAllergyFlag,
        allergyDescription: finalAllergyFlag
          ? finalAllergyDescription.trim()
          : null,
        dietaryRequirements: cleanedDietaryRequirements,
      },
      { transaction },
    );

    // 11. Reload the final table assignment
    return loadBookingDto(transaction, booking.id);
  });
}

/**
 * Modifies a booking on behalf of staff (MH-13/MH-168): party size, allergy
 * flag and dietary requirements can be changed, with table re-allocation via
 * the MH-01 rules when the party size changes.
 *
 * Unlike modifyBookingForHiker, staff can modify any hiker's booking, the
 * slot of the booking cannot be changed here, and the only time constraint
 * is that the slot must not have started yet.
 */
export async function modifyBookingByStaff({
  bookingId,
  numberOfPeople,
  allergyFlag,
  allergyDescription,
  dietaryRequirements,
}) {
  const { Booking, Slot } = models;

  if (!Number.isSafeInteger(bookingId) || bookingId < 1) {
    throw new BookingError(400, "Invalid booking ID");
  }

  return runBookingTransaction(async (transaction) => {
    // 1. Load the booking
    const booking = await Booking.findByPk(bookingId, { transaction });

    if (!booking) {
      throw new BookingError(404, "Booking not found");
    }

    if (!ACTIVE_STATUSES.includes(booking.status)) {
      throw new BookingError(409, "Booking is not active");
    }

    // 2. Staff cannot modify a reservation once its slot has started.
    const slot = await Slot.findByPk(booking.slotId, { transaction });

    if (!slot) {
      throw new BookingError(404, "Slot not found");
    }

    const slotStart = getSlotStart(slot);

    if (Number.isNaN(slotStart.getTime()) || Date.now() >= slotStart.getTime()) {
      throw new BookingError(409, "Slot has already started");
    }

    // PATCH semantics: omitted fields keep their current value.
    const finalNumberOfPeople =
      numberOfPeople === undefined ? booking.numberOfPeople : numberOfPeople;

    const finalAllergyFlag =
      allergyFlag === undefined ? booking.allergyFlag : allergyFlag;

    const finalAllergyDescription =
      allergyDescription === undefined
        ? booking.allergyDescription
        : allergyDescription;

    const finalDietaryRequirements =
      dietaryRequirements === undefined
        ? booking.dietaryRequirements
        : dietaryRequirements;

    // 3. Validate the final state of the booking
    const cleanedDietaryRequirements = validateBookingDetails({
      slotId: booking.slotId,
      numberOfPeople: finalNumberOfPeople,
      allergyFlag: finalAllergyFlag,
      allergyDescription: finalAllergyDescription,
      dietaryRequirements: finalDietaryRequirements,
    });

    // 4. Re-allocate tables only if the party size actually changed.
    if (finalNumberOfPeople !== booking.numberOfPeople) {
      await assertSlotCapacity(transaction, {
        slot,
        numberOfPeople: finalNumberOfPeople,
        excludeBookingId: booking.id,
      });

      const allocatedTables = await allocateTables(transaction, {
        slotId: booking.slotId,
        numberOfPeople: finalNumberOfPeople,
        excludeBookingId: booking.id,
      });

      await saveBookingTables(transaction, booking.id, allocatedTables, {
        replace: true,
      });
    }

    // 5. Update booking data
    await booking.update(
      {
        numberOfPeople: finalNumberOfPeople,
        allergyFlag: finalAllergyFlag,
        allergyDescription: finalAllergyFlag
          ? finalAllergyDescription.trim()
          : null,
        dietaryRequirements: cleanedDietaryRequirements,
        modifiedByStaffAt: new Date(),
      },
      { transaction },
    );

    // 6. Reload the final table assignment
    return loadBookingDto(transaction, booking.id);
  });
}

/**
 * Validates the body of a manual table reassignment: a non-empty list of
 * distinct tables, each with a positive integer seat count.
 */
function validateManualTableAssignment(tables) {
  if (!Array.isArray(tables) || tables.length === 0) {
    throw new BookingError(400, "At least one table must be assigned");
  }

  const seenTableIds = new Set();

  return tables.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new BookingError(400, "Each table assignment must be an object");
    }

    const tableId = Number(entry.tableId);
    const allocatedSeats = Number(entry.allocatedSeats);

    if (!Number.isSafeInteger(tableId) || tableId < 1) {
      throw new BookingError(400, "Invalid table ID");
    }

    if (!Number.isSafeInteger(allocatedSeats) || allocatedSeats < 1) {
      throw new BookingError(400, "allocatedSeats must be a positive integer");
    }

    if (seenTableIds.has(tableId)) {
      throw new BookingError(400, "Duplicate table in the allocation");
    }
    seenTableIds.add(tableId);

    return { tableId, allocatedSeats };
  });
}

/**
 * Manually reassigns the tables of a booking (MH-13/MH-172), overriding the
 * automatic MH-01 split: staff picks exactly which table gets how many
 * seats. The total must match the party size, every table must belong to
 * the booking's slot, and each table must have enough free seats once the
 * other active bookings of the slot are accounted for.
 */
export async function reassignBookingTables({ bookingId, tables }) {
  const { Booking, Slot, DiningTable } = models;

  if (!Number.isSafeInteger(bookingId) || bookingId < 1) {
    throw new BookingError(400, "Invalid booking ID");
  }

  const requestedTables = validateManualTableAssignment(tables);

  return runBookingTransaction(async (transaction) => {
    // 1. Load the booking
    const booking = await Booking.findByPk(bookingId, { transaction });

    if (!booking) {
      throw new BookingError(404, "Booking not found");
    }

    if (!ACTIVE_STATUSES.includes(booking.status)) {
      throw new BookingError(409, "Booking is not active");
    }

    // 2. The total allocated seats must equal the party size.
    const totalAllocatedSeats = requestedTables.reduce(
      (sum, table) => sum + table.allocatedSeats,
      0,
    );

    if (totalAllocatedSeats !== booking.numberOfPeople) {
      throw new BookingError(
        400,
        "Allocated seats must add up to the party size",
      );
    }

    // 3. Every requested table must belong to the booking's slot.
    const slot = await Slot.findByPk(booking.slotId, {
      include: [
        {
          model: DiningTable,
          as: "tables",
          attributes: ["id", "tableNumber", "seats"],
          through: { attributes: [] },
        },
      ],
      transaction,
    });

    if (!slot) {
      throw new BookingError(404, "Slot not found");
    }

    const slotTablesById = new Map(slot.tables.map((table) => [table.id, table]));

    for (const { tableId } of requestedTables) {
      if (!slotTablesById.has(tableId)) {
        throw new BookingError(400, `Table ${tableId} does not belong to this slot`);
      }
    }

    // 4. Each table must have enough free seats, with the other active
    // bookings of the slot accounted for (this booking's own current
    // allocation is ignored, since it is being replaced).
    const freeTables = await findFreeTables(booking.slotId, {
      transaction,
      excludeBookingId: booking.id,
    });
    const freeSeatsByTableId = new Map(
      freeTables.map((table) => [table.id, table.seats]),
    );

    for (const { tableId, allocatedSeats } of requestedTables) {
      const freeSeats = freeSeatsByTableId.get(tableId) ?? 0;

      if (allocatedSeats > freeSeats) {
        const table = slotTablesById.get(tableId);
        throw new BookingError(
          409,
          `Not enough free seats on table ${table.tableNumber}`,
        );
      }
    }

    // 5. Replace the old allocation with the manually chosen one.
    await saveBookingTables(
      transaction,
      booking.id,
      requestedTables.map(({ tableId, allocatedSeats }) => ({
        id: tableId,
        allocatedSeats,
      })),
      { replace: true },
    );

    // 6. Record that staff touched this booking (MH-198).
    await booking.update({ modifiedByStaffAt: new Date() }, { transaction });

    // 7. Reload the final table assignment
    return loadBookingDto(transaction, booking.id);
  });
}

export async function getHikerBookings(id, { upcomingOnly = false } = {}) {
  const hikerId = Number(id);

  if (!Number.isSafeInteger(hikerId) || hikerId < 1) {
    throw new BookingError(400, "Invalid hiker ID");
  }

  const { Booking, Slot, DiningTable } = models;
  const slotInclude = {
    model: Slot,
    as: "slot",
    attributes: [
      "id",
      "date",
      "startTime",
      "duration",
      "meal",
      "totalCapacity",
      "status",
    ],
  };

  if (upcomingOnly) {
    const now = new Date();
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");

    const currentTime = now.toTimeString().slice(0, 8);

    slotInclude.where = {
      [Op.or]: [
        { date: { [Op.gt]: today } },
        {
          date: today,
          startTime: { [Op.gt]: currentTime },
        },
      ],
    };
    slotInclude.required = true;
  }

  const bookings = await Booking.findAll({
    where: { hikerId },
    include: [
      slotInclude,
      {
        model: DiningTable,
        as: "tables",
        attributes: ["id", "tableNumber", "seats"],
        through: {
          attributes: ["allocatedSeats"],
        },
      },
    ],
    order: [
      [{ model: Slot, as: "slot" }, "date", "ASC"],
      [{ model: Slot, as: "slot" }, "startTime", "ASC"],
    ],
  });

  return bookings.map((booking) => {
    const value =
      typeof booking.toJSON === "function" ? booking.toJSON() : { ...booking };

    return {
      id: value.id,
      hikerId: value.hikerId,
      slotId: value.slotId,
      numberOfPeople: value.numberOfPeople,
      status: value.status,
      allergyFlag: value.allergyFlag,
      allergyDescription: value.allergyDescription,
      dietaryRequirements: value.dietaryRequirements ?? [],
      modifiedByStaffAt: value.modifiedByStaffAt,
      slot: value.slot
        ? {
            id: value.slot.id,
            date: value.slot.date,
            startTime: value.slot.startTime,
            duration: value.slot.duration,
            meal: value.slot.meal,
            totalCapacity: value.slot.totalCapacity,
            status: value.slot.status,
          }
        : null,
      tables: mapBookedTables(value.tables),
    };
  });
}

// Validates a calendar date in YYYY-MM-DD format.
function isValidDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsedDate = new Date(`${date}T00:00:00Z`);

  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date
  );
}

/**
 * Lists the active bookings of a slot for staff (MH-13/MH-15): the hiker,
 * the party size, the assigned tables/seats and the dietary requirements,
 * so an employee or warden can review, modify or cancel a reservation.
 */
export async function getStaffBookingsForSlot({ slotId, date }) {
  const normalizedSlotId = Number(slotId);

  if (!Number.isSafeInteger(normalizedSlotId) || normalizedSlotId < 1) {
    throw new BookingError(400, "slotId must be a positive integer");
  }

  if (!isValidDate(date)) {
    throw new BookingError(400, "A valid date in YYYY-MM-DD format is required");
  }

  const { Booking, Slot, User, DiningTable } = models;

  const slot = await Slot.findByPk(normalizedSlotId);

  if (!slot || slot.date !== date) {
    throw new BookingError(404, "Slot not found");
  }

  const bookings = await Booking.findAll({
    where: {
      slotId: normalizedSlotId,
      status: {
        [Op.in]: ACTIVE_STATUSES,
      },
    },
    include: [
      {
        model: User,
        as: "hiker",
        attributes: ["id", "firstName", "lastName", "email", "phone"],
      },
      {
        model: DiningTable,
        as: "tables",
        attributes: ["id", "tableNumber", "seats"],
        through: {
          attributes: ["allocatedSeats"],
        },
      },
    ],
    order: [["id", "ASC"]],
  });

  return bookings.map((booking) => {
    const value =
      typeof booking.toJSON === "function" ? booking.toJSON() : { ...booking };

    return {
      id: value.id,
      numberOfPeople: value.numberOfPeople,
      allergyFlag: value.allergyFlag,
      allergyDescription: value.allergyDescription,
      dietaryRequirements: value.dietaryRequirements ?? [],
      hiker: value.hiker
        ? {
            id: value.hiker.id,
            firstName: value.hiker.firstName,
            lastName: value.hiker.lastName,
            email: value.hiker.email,
            phone: value.hiker.phone,
          }
        : null,
      tables: mapBookedTables(value.tables),
    };
  });
}
