// MH-23: party information can be provided and updated until the hike
// starts. Opens a dialog with the party fields and replaces the party of the
// hike through PUT /api/hikes/:id/party.
import { useRef, useState } from "react";
import { api } from "../api/client.js";
import { isHikeNotStarted } from "./HikeCancellation.jsx";
import { HikePartyFields, buildPartyPayload, partyFormFromHike } from "./HikeParty.jsx";
import "./HikeArrivalConfirmation.css";

function hasParty(hike) {
  return Number.isInteger(hike.partySize) ||
    (Array.isArray(hike.partyMembers) && hike.partyMembers.length > 0);
}

export default function HikePartyEditor({ hike, onHikeUpdated }) {
  const dialogRef = useRef(null);
  const [party, setParty] = useState(() => partyFormFromHike(hike));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function openEditor() {
    setParty(partyFormFromHike(hike));
    setError("");
    dialogRef.current.showModal();
  }

  async function saveParty(event) {
    event.preventDefault();
    if (saving) return;

    const result = buildPartyPayload(party);
    if (result.error) {
      setError(result.error);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const updatedHike = await api.put(`/hikes/${hike.id}/party`, result.party);
      if (updatedHike?.id !== hike.id) {
        throw new Error("Could not verify the updated party. Please refresh the page.");
      }
      dialogRef.current?.close();
      onHikeUpdated(updatedHike);
    } catch (requestError) {
      setError(requestError.message || "Unable to update the party.");
    } finally {
      setSaving(false);
    }
  }

  if (!isHikeNotStarted(hike)) return null;

  const label = hasParty(hike) ? "Edit party" : "Add party";

  return (
    <>
      <button type="button" className="btn btn-outline-secondary hike-party-edit-button" onClick={openEditor}>
        <i className="bi bi-people me-2" aria-hidden="true" />
        {label}
      </button>
      <dialog
        ref={dialogRef}
        className="hike-arrival-dialog hike-party-dialog"
        aria-labelledby={`hike-party-title-${hike.id}`}
        aria-describedby={`hike-party-description-${hike.id}`}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <form onSubmit={saveParty} noValidate>
          <header className="hike-arrival-dialog-header">
            <span className="hike-arrival-dialog-icon" aria-hidden="true">
              <i className="bi bi-people" />
            </span>
            <div>
              <span className="hike-arrival-eyebrow">HIKING ACTIVITIES</span>
              <h2 id={`hike-party-title-${hike.id}`}>Party for {hike.destination}</h2>
            </div>
          </header>
          <p id={`hike-party-description-${hike.id}`} className="hike-arrival-description">
            You can update your party until the hike starts. Leave the party size empty to remove
            the party information.
          </p>

          <HikePartyFields
            value={party}
            onChange={setParty}
            disabled={saving}
            idPrefix={`hike-${hike.id}-party`}
          />

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="hike-arrival-dialog-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={() => dialogRef.current.close()}
            >
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <i className="bi bi-check2" aria-hidden="true" />
              {saving ? "Saving..." : "Save party"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
