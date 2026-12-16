import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client.js";
import RequirementsList from "../../components/RequirementsList.jsx";
import StaffBookingEditModal from "./StaffBookingEditModal.jsx";
import StaffBookingTablesModal from "./StaffBookingTablesModal.jsx";
import StaffBookingCancelModal from "./StaffBookingCancelModal.jsx";
import "./BookingsManager.css";
import { useAuth } from "../../auth/AuthContext.jsx";

const BOOKINGS_PER_PAGE = 5;

function localDate() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatTime(value) {
  return String(value ?? "").slice(0, 5) || "Time unavailable";
}

function isSlotStarted(slot) {
  if (!slot?.date || !slot?.startTime) return true;

  const startTime = String(slot.startTime).match(/^(\d{1,2}):(\d{2})/);
  if (!startTime) return true;

  const start = new Date(
    `${String(slot.date).slice(0, 10)}T${startTime[1].padStart(2, "0")}:${startTime[2]}:00`,
  );
  return Number.isNaN(start.getTime()) || start.getTime() <= Date.now();
}

function formatSlotRange(slot) {
  const match = String(slot.startTime ?? "").match(/^(\d{1,2}):(\d{2})/);
  const duration = Number(slot.duration);
  if (!match || !Number.isFinite(duration) || duration < 0) {
    return formatTime(slot.startTime);
  }

  const startMinutes = Number(match[1]) * 60 + Number(match[2]);
  const endMinutes = startMinutes + duration;
  const endHours = Math.floor(endMinutes / 60) % 24;
  const endMinute = endMinutes % 60;
  const endTime = `${String(endHours).padStart(2, "0")}:${String(endMinute).padStart(2, "0")}`;

  return `${formatTime(slot.startTime)} – ${endTime}`;
}

function formatMeal(value) {
  if (!value) return "Meal";
  return `${String(value).charAt(0)}${String(value).slice(1).toLowerCase()}`;
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function mealIcon(value) {
  return String(value).toUpperCase() === "DINNER" ? "bi-moon-stars" : "bi-sun";
}

function getHikerName(booking) {
  const hiker = booking.hiker ?? {};
  const name = [hiker.firstName, hiker.lastName].filter(Boolean).join(" ");
  return name || booking.hikerName || "Hiker unavailable";
}

function getTableLabel(table) {
  const seats = table.allocatedSeats ?? table.seats;
  return seats == null
    ? `Table ${table.tableNumber}`
    : `Table ${table.tableNumber} (${seats} seats)`;
}

function slotLabel(slot) {
  const status =
    slot.status === "OPEN"
      ? ""
      : ` (${String(slot.status ?? "Unavailable").toLowerCase()})`;
  return `${formatSlotRange(slot)}${status}`;
}

export default function BookingsManager() {
  const [date, setDate] = useState(localDate);
  const [slots, setSlots] = useState([]);
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [bookings, setBookings] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState("");
  const [bookingsError, setBookingsError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [editingBookingId, setEditingBookingId] = useState(null);
  const [reassigningBookingId, setReassigningBookingId] = useState(null);
  const [cancellingBookingId, setCancellingBookingId] = useState(null);
  const [slotOccupancy, setSlotOccupancy] = useState(null);
  const [occupancyLoading, setOccupancyLoading] = useState(false);
  const [occupancyError, setOccupancyError] = useState("");
  const [occupancyRetryCount, setOccupancyRetryCount] = useState(0);

  const { user } = useAuth() ?? {};
  const isWarden = user?.role === "WARDEN";

  useEffect(() => {
    let active = true;

    async function loadSlots() {
      setSlotsLoading(true);
      setSlotsError("");
      setSelectedSlotId("");
      setBookings([]);
      setBookingsError("");

      try {
        const result = await api.get(`/slots?date=${encodeURIComponent(date)}`);
        if (!Array.isArray(result)) {
          throw new Error("Unexpected response while loading slots.");
        }

        const sortedSlots = [...result].sort((first, second) =>
          String(first.startTime).localeCompare(String(second.startTime)),
        );
        if (!active) return;

        setSlots(sortedSlots);
        const firstOpenSlot = sortedSlots.find(
          (slot) => slot.status === "OPEN",
        );
        setSelectedSlotId(firstOpenSlot ? String(firstOpenSlot.id) : "");
      } catch (requestError) {
        if (active) {
          setSlots([]);
          setSlotsError(requestError.message || "Could not load slots.");
        }
      } finally {
        if (active) setSlotsLoading(false);
      }
    }

    void loadSlots();
    return () => {
      active = false;
    };
  }, [date]);

  useEffect(() => {
    if (!selectedSlotId) {
      setBookings([]);
      setBookingsLoading(false);
      return undefined;
    }

    let active = true;
    const params = new URLSearchParams({
      date,
      slotId: selectedSlotId,
    });

    async function loadBookings() {
      setBookingsLoading(true);
      setBookingsError("");
      setBookings([]);

      try {
        const result = await api.get(`/bookings/staff?${params}`);
        if (!Array.isArray(result)) {
          throw new Error("Unexpected response while loading bookings.");
        }
        if (active) setBookings(result);
      } catch (requestError) {
        if (active) {
          setBookingsError(
            requestError.message || "Could not load reservations.",
          );
        }
      } finally {
        if (active) setBookingsLoading(false);
      }
    }

    void loadBookings();
    return () => {
      active = false;
    };
  }, [date, selectedSlotId]);

  const selectedSlot = useMemo(
    () => slots.find((slot) => String(slot.id) === selectedSlotId),
    [selectedSlotId, slots],
  );

  useEffect(() => {
    if (!reassigningBookingId || !selectedSlot) {
      setSlotOccupancy(null);
      setOccupancyLoading(false);
      setOccupancyError("");
      return undefined;
    }

    let active = true;
    const slotDate = String(selectedSlot.date ?? "").slice(0, 10);
    setSlotOccupancy(null);
    setOccupancyLoading(true);
    setOccupancyError("");

    async function loadSlotOccupancy() {
      try {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(slotDate)) {
          throw new Error("The selected slot has no valid date.");
        }

        const params = new URLSearchParams({ from: slotDate, to: slotDate });
        const result = await api.get(`/slots/occupancy?${params}`);
        if (!Array.isArray(result)) {
          throw new Error("Unexpected response while loading table occupancy.");
        }

        const occupancy = result.find(
          (slot) => Number(slot.id) === Number(selectedSlot.id),
        );
        if (!occupancy) {
          throw new Error("Occupancy was not found for the selected slot.");
        }

        if (active) setSlotOccupancy(occupancy);
      } catch (requestError) {
        if (active) {
          setOccupancyError(
            requestError.message || "Could not load table occupancy.",
          );
        }
      } finally {
        if (active) setOccupancyLoading(false);
      }
    }

    void loadSlotOccupancy();
    return () => {
      active = false;
    };
  }, [occupancyRetryCount, reassigningBookingId, selectedSlot]);

  function openTableReassignment(bookingId) {
    setSlotOccupancy(null);
    setOccupancyLoading(true);
    setOccupancyError("");
    setReassigningBookingId(bookingId);
  }

  function retrySlotOccupancy() {
    setOccupancyRetryCount((count) => count + 1);
  }

  const pageCount = Math.ceil(bookings.length / BOOKINGS_PER_PAGE);
  const pageNumber = Math.min(currentPage, Math.max(pageCount, 1));
  const pageBookings = bookings.slice(
    (pageNumber - 1) * BOOKINGS_PER_PAGE,
    pageNumber * BOOKINGS_PER_PAGE,
  );
  const editingBooking = bookings.find(
    (booking) => booking.id === editingBookingId,
  );
  const reassigningBooking = bookings.find(
    (booking) => booking.id === reassigningBookingId,
  );
  const cancellingBooking = bookings.find(
    (booking) => booking.id === cancellingBookingId,
  );
  const canEditBookings = !isSlotStarted(selectedSlot);
  const canCancelBooking = (status) => {
    if (status == null) return true;
    return ["CONFIRMED", "PENDING"].includes(status);
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [date, selectedSlotId]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, Math.max(pageCount, 1)));
  }, [pageCount]);

  return (
    <section className="staff-bookings-page">
      <header className="staff-bookings-header">
        <div>
          <span className="staff-bookings-eyebrow">STAFF / RESERVATIONS</span>
          <h1>Manage reservations</h1>
          <p>Choose a date and slot to review its active reservations.</p>
        </div>
        <Link
          className="btn btn-primary staff-bookings-create-link"
          to="/staff/bookings/new"
        >
          <i className="bi bi-plus-lg" aria-hidden="true" />
          Create booking
        </Link>
      </header>

      <form
        className="staff-bookings-filter"
        onSubmit={(event) => event.preventDefault()}
      >
        <label htmlFor="staff-bookings-date">
          Date
          <input
            id="staff-bookings-date"
            type="date"
            required
            value={date}
            onChange={(event) => {
              setEditingBookingId(null);
              setReassigningBookingId(null);
              setDate(event.target.value);
            }}
          />
        </label>

        <label htmlFor="staff-bookings-slot">
          Slot
          <select
            id="staff-bookings-slot"
            value={selectedSlotId}
            onChange={(event) => {
              setEditingBookingId(null);
              setReassigningBookingId(null);
              setSelectedSlotId(event.target.value);
            }}
            disabled={slotsLoading || slots.length === 0}
          >
            <option value="" disabled>
              {slotsLoading
                ? "Loading slots..."
                : slots.length === 0
                  ? "No slots available"
                  : "Select a slot"}
            </option>
            {slots.map((slot) => (
              <option
                key={slot.id}
                value={slot.id}
                disabled={slot.status !== "OPEN"}
              >
                {slotLabel(slot)}
              </option>
            ))}
          </select>
        </label>
      </form>

      {slotsError && (
        <p
          className="staff-bookings-message staff-bookings-error mt-3"
          role="alert"
        >
          {slotsError}
        </p>
      )}

      {!slotsLoading && !slotsError && slots.length === 0 && (
        <p className="staff-bookings-message mt-3" role="status">
          No slots are scheduled for this date.
        </p>
      )}

      {!slotsLoading &&
        !slotsError &&
        slots.length > 0 &&
        !slots.some((slot) => slot.status === "OPEN") && (
          <p className="staff-bookings-message mt-3" role="status">
            No open slots are available for this date.
          </p>
        )}

      {selectedSlot && (
        <section
          className="staff-bookings-results"
          aria-label="Selected slot reservations"
        >
          <div className="staff-bookings-results-heading">
            <div
              className="staff-bookings-slot-summary"
              aria-label="Selected slot"
            >
              <span className="staff-bookings-summary-label me-2">
                Active reservations
              </span>
              <span className="staff-bookings-summary-date">
                <i className="bi bi-calendar3" aria-hidden="true" />
                {formatDate(date)}
              </span>
              <span className="staff-bookings-summary-range">
                <i className="bi bi-clock" aria-hidden="true" />
                {formatSlotRange(selectedSlot)}
              </span>
              <span
                className={`staff-bookings-summary-meal staff-bookings-summary-meal--${String(selectedSlot.meal).toLowerCase()}`}
              >
                <i
                  className={`bi ${mealIcon(selectedSlot.meal)}`}
                  aria-hidden="true"
                />
                {formatMeal(selectedSlot.meal)}
              </span>
            </div>
            {!bookingsLoading && !bookingsError && (
              <span className="staff-bookings-count">
                {bookings.length}{" "}
                {bookings.length === 1 ? "reservation" : "reservations"}
              </span>
            )}
          </div>

          {bookingsLoading ? (
            <p className="staff-bookings-message" role="status">
              Loading reservations...
            </p>
          ) : bookingsError ? (
            <p
              className="staff-bookings-message staff-bookings-error"
              role="alert"
            >
              {bookingsError}
            </p>
          ) : bookings.length === 0 ? (
            <p className="staff-bookings-message" role="status">
              No active reservations for this slot.
            </p>
          ) : (
            <ul className="staff-bookings-list">
              {pageBookings.map((booking) => {
                const partyRequirements = Array.isArray(
                  booking.dietaryRequirements,
                )
                  ? booking.dietaryRequirements.filter(
                      (requirement) => requirement?.description,
                    )
                  : [];
                const hasAllergies = partyRequirements.some(
                  (requirement) => requirement.allergies,
                );

                return (
                  <li key={booking.id}>
                    <article className="staff-booking-card">
                      <header className="staff-booking-card-heading">
                        <div>
                          <div className="active-hike-identity-label">
                            <span className="active-hike-label">HIKER</span>
                          </div>
                          <h2>{getHikerName(booking)}</h2>
                          {(booking.hiker?.email || booking.hiker?.phone) && (
                            <div className="staff-booking-contact">
                              {booking.hiker.email && (
                                <a href={`mailto:${booking.hiker.email}`}>
                                  <i
                                    className="bi bi-envelope"
                                    aria-hidden="true"
                                  />
                                  {booking.hiker.email}
                                </a>
                              )}
                              {booking.hiker.phone && (
                                <a href={`tel:${booking.hiker.phone}`}>
                                  <i
                                    className="bi bi-telephone"
                                    aria-hidden="true"
                                  />
                                  {booking.hiker.phone}
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="staff-booking-card-actions">
                          <div className="staff-booking-badges">
                            {hasAllergies && (
                              <span className="staff-booking-allergy-badge">
                                <i
                                  className="bi bi-exclamation-triangle-fill"
                                  aria-hidden="true"
                                />
                                Contains allergies
                              </span>
                            )}
                            <span className="staff-booking-party">
                              {booking.numberOfPeople}{" "}
                              {booking.numberOfPeople === 1
                                ? "guest"
                                : "guests"}
                            </span>
                          </div>
                        </div>
                      </header>

                      <dl className="staff-booking-details">
                        <div>
                          <dt>Tables</dt>
                          <dd>
                            {booking.tables?.length
                              ? booking.tables.map(getTableLabel).join(", ")
                              : "Not assigned"}
                          </dd>
                        </div>
                        {partyRequirements.length > 0 && (
                          <div>
                            <dt>Party requirements</dt>
                            <dd>
                              <RequirementsList
                                partyRequirements={partyRequirements}
                              />
                            </dd>
                          </div>
                        )}
                      </dl>
                      <div className="staff-bookings-card-actions-footer">
                        <button
                          type="button"
                          className="btn staff-booking-edit-button"
                          onClick={() => {
                            setReassigningBookingId(null);
                            setCancellingBookingId(null);
                            setEditingBookingId(booking.id);
                          }}
                          aria-label={`Modify booking for ${getHikerName(booking)}`}
                          disabled={!canEditBookings}
                          title={
                            canEditBookings
                              ? undefined
                              : "This reservation can no longer be modified because the slot has started."
                          }
                        >
                          <i className="bi bi-pencil" aria-hidden="true" />
                          <span>Modify booking</span>
                        </button>
                        <button
                          type="button"
                          className="btn staff-booking-edit-button"
                          onClick={() => {
                            setEditingBookingId(null);
                            setCancellingBookingId(null);
                            openTableReassignment(booking.id);
                          }}
                          aria-label={`Reassign tables for ${getHikerName(booking)}`}
                          disabled={!canEditBookings}
                          title={
                            canEditBookings
                              ? undefined
                              : "This reservation can no longer be modified because the slot has started."
                          }
                        >
                          <i className="bi bi-grid" aria-hidden="true" />
                          <span>Reassign tables</span>
                        </button>
                        {isWarden && (
                          <button
                            type="button"
                            className="btn staff-booking-cancel-button"
                            onClick={() => {
                              setEditingBookingId(null);
                              setReassigningBookingId(null);
                              setCancellingBookingId(booking.id);
                            }}
                            aria-label={`Cancel booking for ${getHikerName(booking)}`}
                            disabled={!canCancelBooking(booking.status)}
                            title={
                              canCancelBooking(booking.status)
                                ? undefined
                                : "This reservation can no longer be cancelled because it has already been cancelled."
                            }
                          >
                            <i className="bi bi-x" aria-hidden="true" />
                            <span>Cancel booking</span>
                          </button>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
          {pageCount > 1 && (
            <nav
              className="staff-bookings-pagination"
              aria-label="Reservations pages"
            >
              <ul className="pagination justify-content-end">
                <li
                  className={`page-item${pageNumber === 1 ? " disabled" : ""}`}
                >
                  <button
                    className="page-link"
                    type="button"
                    aria-label="Previous page"
                    onClick={() => setCurrentPage(pageNumber - 1)}
                    disabled={pageNumber === 1}
                  >
                    <span aria-hidden="true">&lt;</span>
                  </button>
                </li>
                {Array.from({ length: pageCount }, (_, index) => {
                  const page = index + 1;
                  const isCurrentPage = page === pageNumber;

                  return (
                    <li
                      className={`page-item${isCurrentPage ? " active" : ""}`}
                      key={page}
                    >
                      <button
                        className="page-link"
                        type="button"
                        aria-current={isCurrentPage ? "page" : undefined}
                        onClick={() => setCurrentPage(page)}
                      >
                        {page}
                      </button>
                    </li>
                  );
                })}
                <li
                  className={`page-item${pageNumber === pageCount ? " disabled" : ""}`}
                >
                  <button
                    className="page-link"
                    type="button"
                    aria-label="Next page"
                    onClick={() => setCurrentPage(pageNumber + 1)}
                    disabled={pageNumber === pageCount}
                  >
                    <span aria-hidden="true">&gt;</span>
                  </button>
                </li>
              </ul>
            </nav>
          )}
        </section>
      )}
      {editingBooking && selectedSlot && (
        <StaffBookingEditModal
          booking={editingBooking}
          slot={selectedSlot}
          onClose={() => setEditingBookingId(null)}
          onBookingUpdated={(updatedBooking) => {
            setBookings((current) =>
              current.map((booking) =>
                booking.id === updatedBooking.id
                  ? { ...booking, ...updatedBooking }
                  : booking,
              ),
            );
          }}
        />
      )}
      {reassigningBooking && selectedSlot && (
        <StaffBookingTablesModal
          booking={reassigningBooking}
          occupancy={slotOccupancy}
          occupancyLoading={occupancyLoading}
          occupancyError={occupancyError}
          onRetryOccupancy={retrySlotOccupancy}
          onClose={() => setReassigningBookingId(null)}
          onBookingUpdated={(updatedBooking) => {
            setBookings((current) =>
              current.map((booking) =>
                booking.id === updatedBooking.id
                  ? { ...booking, ...updatedBooking }
                  : booking,
              ),
            );
          }}
        />
      )}
      {cancellingBooking &&
        selectedSlot &&
        isWarden && (
          <StaffBookingCancelModal
            booking={cancellingBooking}
            onClose={() => setCancellingBookingId(null)}
            onBookingCancelled={(cancelledBooking) => {
              setBookings((current) =>
                current.filter((booking) => booking.id !== cancelledBooking.id),
              );
            }}
          />
        )}
    </section>
  );
}
