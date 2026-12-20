import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api/client.js";
import "./StaffBookingTablesModal.css";

function normalizeAssignments(tables) {
  return (tables ?? [])
    .map((table) => ({
      tableId: Number(table.id ?? table.tableId),
      allocatedSeats: Number(table.allocatedSeats),
    }))
    .filter(
      (table) =>
        Number.isSafeInteger(table.tableId) &&
        Number.isSafeInteger(table.allocatedSeats) &&
        table.allocatedSeats > 0,
    )
    .sort((first, second) => first.tableId - second.tableId);
}

function sameAssignments(first, second) {
  const normalizedFirst = normalizeAssignments(first);
  const normalizedSecond = normalizeAssignments(second);
  return (
    normalizedFirst.length === normalizedSecond.length &&
    normalizedFirst.every(
      (assignment, index) =>
        assignment.tableId === normalizedSecond[index].tableId &&
        assignment.allocatedSeats === normalizedSecond[index].allocatedSeats,
    )
  );
}

export default function StaffBookingTablesModal({
  booking,
  occupancy,
  occupancyLoading,
  occupancyError,
  onRetryOccupancy,
  onClose,
  onBookingUpdated,
}) {
  const [tableSeats, setTableSeats] = useState(() =>
    Object.fromEntries(
      (booking.tables ?? []).map((table) => [
        String(table.id),
        Number(table.allocatedSeats),
      ]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const slotTables = useMemo(() => {
    const assignedSeatsByTable = new Map(
      (booking.tables ?? []).map((table) => [
        Number(table.id),
        Number(table.allocatedSeats ?? 0),
      ]),
    );

    return (occupancy?.tables ?? [])
      .map((table) => {
        const totalSeats = Number(table.totalSeats);
        const remainingSeats = Number(table.remainingSeats);
        const assignedSeats = assignedSeatsByTable.get(Number(table.id)) ?? 0;

        return {
          id: Number(table.id),
          tableNumber: Number(table.tableNumber),
          freeSeats: remainingSeats,
          currentBookingSeats: assignedSeats,
          assignableSeats: Math.min(
            totalSeats,
            remainingSeats + assignedSeats,
          ),
        };
      })
      .sort((first, second) => first.tableNumber - second.tableNumber);
  }, [booking.tables, occupancy]);

  const tableAssignments = slotTables
    .map((table) => ({
      tableId: Number(table.id),
      allocatedSeats: Number(tableSeats[String(table.id)] ?? 0),
    }))
    .filter((table) => table.allocatedSeats > 0);
  const allocatedSeats = tableAssignments.reduce(
    (total, table) => total + table.allocatedSeats,
    0,
  );
  const displayedAllocatedSeats = Object.values(tableSeats).reduce(
    (total, seats) => total + Number(seats || 0),
    0,
  );
  const partySize = Number(booking.numberOfPeople);
  const allocationIsValid =
    Boolean(occupancy) &&
    !occupancyLoading &&
    !occupancyError &&
    Number.isSafeInteger(partySize) &&
    partySize > 0 &&
    allocatedSeats === partySize &&
    slotTables.every(
      (table) =>
        Number.isSafeInteger(Number(tableSeats[String(table.id)] ?? 0)) &&
        Number(tableSeats[String(table.id)] ?? 0) >= 0 &&
        Number(tableSeats[String(table.id)] ?? 0) <= table.assignableSeats,
    );
  const assignmentsChanged = !sameAssignments(tableAssignments, booking.tables);

  useEffect(() => {
    document.body.classList.add("modal-open");
    closeButtonRef.current?.focus();

    return () => document.body.classList.remove("modal-open");
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving) {
        onCloseRef.current();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [saving]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!allocationIsValid) {
      setError("Assigned seats must match the party size and table capacity.");
      return;
    }
    if (!assignmentsChanged) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      const updatedBooking = await api.put(`/bookings/${booking.id}/tables`, {
        tables: tableAssignments,
      });
      onBookingUpdated(updatedBooking);
      onClose();
    } catch (requestError) {
      setError(requestError.message || "Could not reassign the tables.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="modal-backdrop fade show" aria-hidden="true" />
      <div
        className="modal fade show d-block staff-booking-tables-modal"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`staff-booking-tables-title-${booking.id}`}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) onClose();
        }}
      >
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content">
            <header className="modal-header">
              <div>
                <h2
                  className="modal-title fs-5"
                  id={`staff-booking-tables-title-${booking.id}`}
                >
                  Reassign tables
                </h2>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="btn-close"
                aria-label="Close"
                onClick={onClose}
                disabled={saving}
              />
            </header>

            <div className="d-flex justify-content-center mt-2">
              <p className="staff-booking-tables-summary">
                {booking.hiker?.firstName} {booking.hiker?.lastName}
                {" · "}
                {partySize} {partySize === 1 ? "guest" : "guests"}
              </p>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body staff-booking-tables-body">
                <p
                  className={`staff-booking-tables-count${allocatedSeats === partySize ? " is-valid" : ""}`}
                  aria-live="polite"
                >
                  {displayedAllocatedSeats} / {partySize} seats assigned
                </p>
                {occupancyLoading ? (
                  <p className="staff-booking-tables-hint" role="status">
                    Loading table occupancy...
                  </p>
                ) : occupancyError ? (
                  <div className="staff-booking-tables-error" role="alert">
                    <p>{occupancyError}</p>
                    <button
                      type="button"
                      className="btn btn-outline-secondary"
                      onClick={onRetryOccupancy}
                      disabled={saving}
                    >
                      Retry
                    </button>
                  </div>
                ) : slotTables.length > 0 ? (
                  <ul className="staff-booking-tables-list">
                    {slotTables.map((table) => {
                      const assignedSeats = Number(
                        tableSeats[String(table.id)] ?? 0,
                      );
                      const availableAfterAssignment = Math.max(
                        0,
                        table.freeSeats +
                          table.currentBookingSeats -
                          assignedSeats,
                      );

                      return (
                        <li key={table.id}>
                          <label
                            htmlFor={`staff-booking-tables-${booking.id}-${table.id}`}
                          >
                            <span>
                              <strong>Table {table.tableNumber}</strong>
                              <small>
                                {availableAfterAssignment}{" "}
                                {availableAfterAssignment === 1
                                  ? "seat available"
                                  : "seats available"}
                              </small>
                            </span>
                            <input
                              id={`staff-booking-tables-${booking.id}-${table.id}`}
                              className="form-control"
                              type="number"
                              min="0"
                              max={table.assignableSeats}
                              step="1"
                              value={tableSeats[String(table.id)] ?? 0}
                              aria-label={`Seats assigned to table ${table.tableNumber}`}
                              onChange={(event) => {
                                setError("");
                                setTableSeats((current) => ({
                                  ...current,
                                  [String(table.id)]: event.target.value,
                                }));
                              }}
                              disabled={saving || table.assignableSeats === 0}
                            />
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="staff-booking-tables-hint">
                    No tables are assigned to this slot.
                  </p>
                )}
                {error && (
                  <p className="staff-booking-tables-error" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <footer className="modal-footer staff-booking-tables-footer">
                <button
                  type="button"
                  className="btn btn-outline-secondary px-3 py-2"
                  onClick={onClose}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn staff-booking-tables-save-button px-3 py-2"
                  disabled={saving || !assignmentsChanged || !allocationIsValid}
                >
                  {saving ? "Saving..." : "Save table assignment"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
