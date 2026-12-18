import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client.js";
import "./StaffBookingCancelModal.css";

export default function StaffBookingCancelModal({
  booking,
  onClose,
  onBookingCancelled,
}) {
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const backButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    document.body.classList.add("modal-open");
    backButtonRef.current?.focus();

    return () => document.body.classList.remove("modal-open");
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !cancelling) {
        onCloseRef.current();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cancelling]);

  async function handleCancel() {
    setError("");
    setCancelling(true);

    try {
      const cancelledBooking = await api.patch(
        `/bookings/${booking.id}/cancel`,
      );
      onBookingCancelled(cancelledBooking);
      onClose();
    } catch (requestError) {
      setError(requestError.message || "Could not cancel the booking.");
      setCancelling(false);
    }
  }

  return (
    <>
      <div className="modal-backdrop fade show" aria-hidden="true" />
      <div
        className="modal fade show d-block staff-booking-cancel-modal"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`staff-booking-cancel-title-${booking.id}`}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !cancelling) onClose();
        }}
      >
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-body">
              <div className="staff-booking-cancel-icon" aria-hidden="true">
                <i className="bi bi-exclamation-triangle-fill" />
              </div>
              <h2
                className="staff-booking-cancel-title"
                id={`staff-booking-cancel-title-${booking.id}`}
              >
                Cancel booking?
              </h2>
              <p className="staff-booking-cancel-message">
                Are you sure you want to cancel{" "}
                <strong>
                  {booking.hiker?.firstName} {booking.hiker?.lastName}
                </strong>
                ’s booking? This action cannot be undone.
              </p>
              {error && (
                <p className="staff-booking-cancel-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="modal-footer staff-booking-cancel-footer d-flex justify-content-center">
              <button
                ref={backButtonRef}
                type="button"
                className="btn btn-outline-secondary staff-booking-cancel-back px-3 py-2"
                onClick={onClose}
                disabled={cancelling}
              >
                Keep Booking
              </button>
              <button
                type="button"
                className="btn btn-danger staff-booking-cancel-confirm px-3 py-2"
                onClick={handleCancel}
                disabled={cancelling}
              >
                {cancelling ? "Cancelling..." : "Cancel booking"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
