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
        <h2 id={`hike-arrival-title-${hike.id}`}>Confirm safe arrival</h2>
        <p id={`hike-arrival-description-${hike.id}`}>
          Have you safely returned from your hike to <strong>{hike.destination}</strong>?
          Confirming will mark this hike as returned.
        </p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="hike-arrival-dialog-actions">
          <button type="button" className="btn btn-secondary" autoFocus disabled={confirming} onClick={() => dialogRef.current.close()}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={confirming} onClick={confirmArrival}>
            {confirming ? "Confirming..." : "Confirm arrival"}
          </button>
        </div>
      </dialog>
    </>
  );
}
