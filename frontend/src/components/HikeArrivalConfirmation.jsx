import { useRef, useState } from "react";
import { api } from "../api/client.js";
import "./HikeArrivalConfirmation.css";

export default function HikeArrivalConfirmation({ hike, onHikeUpdated }) {
  const dialogRef = useRef(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  function openConfirmation() {
    setError("");
    dialogRef.current.showModal();
  }

  async function confirmArrival() {
    if (confirming || hike.status !== "ONGOING") return;

    setConfirming(true);
    setError("");
    try {
      const updatedHike = await api.patch(`/hikes/${hike.id}/close`);
      if (updatedHike?.id !== hike.id || updatedHike.status !== "RETURNED") {
        throw new Error("Could not verify the updated hike status. Please refresh the page.");
      }
      dialogRef.current?.close();
      onHikeUpdated(updatedHike);
    } catch (requestError) {
      setError(requestError.message || "Unable to confirm safe arrival.");
    } finally {
      setConfirming(false);
    }
  }

  if (hike.status !== "ONGOING") return null;

  return (
    <>
      <button type="button" className="btn btn-primary hike-arrival-button" onClick={openConfirmation}>
        <i className="bi bi-check-circle me-2" aria-hidden="true" />
        Confirm safe arrival
      </button>
      <dialog
        ref={dialogRef}
        className="hike-arrival-dialog"
        aria-labelledby={`hike-arrival-title-${hike.id}`}
        aria-describedby={`hike-arrival-description-${hike.id}`}
        onCancel={(event) => {
          if (confirming) event.preventDefault();
        }}
      >
        <header className="hike-arrival-dialog-header">
          <span className="hike-arrival-dialog-icon" aria-hidden="true">
            <i className="bi bi-check-circle" />
          </span>
          <div>
            <span className="hike-arrival-eyebrow">HIKING ACTIVITIES</span>
            <h2 id={`hike-arrival-title-${hike.id}`}>Confirm safe arrival</h2>
          </div>
        </header>
        <p id={`hike-arrival-description-${hike.id}`} className="hike-arrival-description">
          Have you safely returned from this hike? Confirming will mark your hike as returned.
        </p>
        <div className="hike-arrival-summary">
          <span className="hike-arrival-summary-icon" aria-hidden="true">
            <i className="bi bi-geo-alt" />
          </span>
          <div>
            <span className="hike-arrival-summary-label">Destination</span>
            <strong>{hike.destination}</strong>
          </div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="hike-arrival-dialog-actions">
          <button type="button" className="btn btn-secondary" autoFocus disabled={confirming} onClick={() => dialogRef.current.close()}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={confirming} onClick={confirmArrival}>
            <i className="bi bi-check-circle" aria-hidden="true" />
            {confirming ? "Confirming..." : "Confirm arrival"}
          </button>
        </div>
      </dialog>
    </>
  );
}
