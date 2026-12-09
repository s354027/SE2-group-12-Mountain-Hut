// MH-156: a hiker can cancel a registered hike that has not started yet.
// Once the departure time has passed the hike can only be closed with
// "Confirm safe arrival" (MH-22).
import { useRef, useState } from "react";
import { api } from "../api/client.js";
import "./HikeArrivalConfirmation.css";

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function isHikeNotStarted(hike, now = Date.now()) {
  const departure = new Date(hike.departureTime).getTime();
  return hike.status === "ONGOING" && Number.isFinite(departure) && departure > now;
}

export default function HikeCancellation({ hike, onHikeUpdated }) {
  const dialogRef = useRef(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");

  function openConfirmation() {
    setError("");
    dialogRef.current.showModal();
  }

  async function cancelHike() {
    if (cancelling) return;

    setCancelling(true);
    setError("");
    try {
      const updatedHike = await api.patch(`/hikes/${hike.id}/cancel`);
      if (updatedHike?.id !== hike.id || updatedHike.status !== "CANCELLED") {
        throw new Error("Could not verify the updated hike status. Please refresh the page.");
      }
      dialogRef.current?.close();
      onHikeUpdated(updatedHike);
    } catch (requestError) {
      setError(requestError.message || "Unable to cancel the hike.");
    } finally {
      setCancelling(false);
    }
  }

  if (!isHikeNotStarted(hike)) return null;

  return (
    <>
      <button type="button" className="btn btn-outline-danger hike-cancel-button" onClick={openConfirmation}>
        <i className="bi bi-x-circle me-2" aria-hidden="true" />
        Cancel hike
      </button>
      <dialog
        ref={dialogRef}
        className="hike-arrival-dialog hike-cancel-dialog"
        aria-labelledby={`hike-cancel-title-${hike.id}`}
        aria-describedby={`hike-cancel-description-${hike.id}`}
        onCancel={(event) => {
          if (cancelling) event.preventDefault();
        }}
      >
        <header className="hike-arrival-dialog-header">
          <span className="hike-arrival-dialog-icon hike-cancel-dialog-icon" aria-hidden="true">
            <i className="bi bi-x-circle" />
          </span>
          <div>
            <span className="hike-arrival-eyebrow">HIKING ACTIVITIES</span>
            <h2 id={`hike-cancel-title-${hike.id}`}>Cancel this hike?</h2>
          </div>
        </header>
        <p id={`hike-cancel-description-${hike.id}`} className="hike-arrival-description">
          The hike has not started yet. Cancelling it removes it from the hikes monitored by the hut staff.
          This cannot be undone: register the hike again if your plans change.
        </p>
        <div className="hike-arrival-summary">
          <span className="hike-arrival-summary-icon" aria-hidden="true">
            <i className="bi bi-geo-alt" />
          </span>
          <div>
            <span className="hike-arrival-summary-label">Destination</span>
            <strong>{hike.destination}</strong>
            <span className="hike-arrival-summary-label">Departure</span>
            <strong>{formatDateTime(hike.departureTime)}</strong>
          </div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="hike-arrival-dialog-actions">
          <button type="button" className="btn btn-secondary" autoFocus disabled={cancelling} onClick={() => dialogRef.current.close()}>
            Keep hike
          </button>
          <button type="button" className="btn btn-danger" disabled={cancelling} onClick={cancelHike}>
            <i className="bi bi-x-circle" aria-hidden="true" />
            {cancelling ? "Cancelling..." : "Cancel hike"}
          </button>
        </div>
      </dialog>
    </>
  );
}
