import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client.js";
import RequirementsList from "../../components/RequirementsList.jsx";
import "./StaffBookingEditModal.css";

function normalizeRequirements(requirements) {
  return Array.isArray(requirements)
    ? requirements.map((requirement) => ({
        allergies: Boolean(requirement.allergies),
        description: String(requirement.description ?? "").trim(),
      }))
    : [];
}

function sameRequirements(first, second) {
  const normalizedFirst = normalizeRequirements(first);
  const normalizedSecond = normalizeRequirements(second);
  return (
    normalizedFirst.length === normalizedSecond.length &&
    normalizedFirst.every(
      (requirement, index) =>
        requirement.description === normalizedSecond[index].description &&
        requirement.allergies === normalizedSecond[index].allergies,
    )
  );
}

export default function StaffBookingEditModal({
  booking,
  slot,
  onClose,
  onBookingUpdated,
}) {
  const [numberOfPeople, setNumberOfPeople] = useState(
    String(booking.numberOfPeople),
  );
  const [dietaryRequirements, setDietaryRequirements] = useState(() =>
    normalizeRequirements(booking.dietaryRequirements),
  );
  const [requirementFormOpen, setRequirementFormOpen] = useState(false);
  const [editingRequirementIndex, setEditingRequirementIndex] = useState(null);
  const [requirementDescription, setRequirementDescription] = useState("");
  const [requirementIsAllergy, setRequirementIsAllergy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const partySize = Number(numberOfPeople);
  const detailsChanged =
    partySize !== Number(booking.numberOfPeople) ||
    !sameRequirements(dietaryRequirements, booking.dietaryRequirements);
  const hasChanges = detailsChanged;

  useEffect(() => {
    document.body.classList.add("modal-open");
    closeButtonRef.current?.focus();

    return () => document.body.classList.remove("modal-open");
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape" && !saving && !requirementFormOpen) {
        onCloseRef.current();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [requirementFormOpen, saving]);

  function openRequirementForm(index = null) {
    setEditingRequirementIndex(index);
    setRequirementDescription(
      index === null ? "" : (dietaryRequirements[index]?.description ?? ""),
    );
    setRequirementIsAllergy(
      index === null ? false : Boolean(dietaryRequirements[index]?.allergies),
    );
    setRequirementFormOpen(true);
  }

  function closeRequirementForm() {
    setRequirementFormOpen(false);
    setEditingRequirementIndex(null);
    setRequirementDescription("");
    setRequirementIsAllergy(false);
  }

  function saveRequirement(event) {
    event.preventDefault();
    const description = requirementDescription.trim();
    if (!description) return;

    const requirement = {
      description,
      allergies: requirementIsAllergy,
    };
    setDietaryRequirements((current) =>
      editingRequirementIndex === null
        ? [...current, requirement]
        : current.map((item, index) =>
            index === editingRequirementIndex ? requirement : item,
          ),
    );
    closeRequirementForm();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!Number.isSafeInteger(partySize) || partySize < 1) {
      setError("Enter a valid number of people.");
      return;
    }
    if (!hasChanges) {
      onClose();
      return;
    }

    setSaving(true);
    let updatedBooking = booking;

    try {
      if (detailsChanged) {
        updatedBooking = await api.patch(`/bookings/${booking.id}/staff`, {
          numberOfPeople: partySize,
          dietaryRequirements,
        });
      }

      onBookingUpdated(updatedBooking);
      onClose();
    } catch (requestError) {
      setError(requestError.message || "Could not update the booking.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="modal-backdrop fade show" aria-hidden="true" />
      <div
        className="modal fade show d-block staff-booking-edit-modal"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`staff-booking-edit-title-${booking.id}`}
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
                  id={`staff-booking-edit-title-${booking.id}`}
                >
                  Modify booking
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
              <p className="staff-booking-edit-summary mb-0 justify-content-center">
                {booking.hiker?.firstName} {booking.hiker?.lastName}
                {" · "}
                {booking.numberOfPeople}{" "}
                {booking.numberOfPeople === 1 ? "guest" : "guests"}
              </p>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body staff-booking-edit-body">
                <section
                  className="staff-booking-edit-section"
                  aria-labelledby={`staff-booking-edit-party-title-${booking.id}`}
                >
                  <h3 id={`staff-booking-edit-party-title-${booking.id}`}>
                    Party size
                  </h3>
                  <label htmlFor={`staff-booking-edit-party-${booking.id}`}>
                    Number of people
                    <input
                      id={`staff-booking-edit-party-${booking.id}`}
                      className="form-control"
                      type="number"
                      min="1"
                      max={slot.totalCapacity}
                      step="1"
                      value={numberOfPeople}
                      onChange={(event) =>
                        setNumberOfPeople(event.target.value)
                      }
                      required
                      disabled={saving}
                    />
                  </label>
                  <p className="staff-booking-edit-hint">
                    Changing the party size automatically reallocates tables.
                  </p>
                </section>

                <section
                  className="staff-booking-edit-section"
                  aria-labelledby={`staff-booking-edit-requirements-title-${booking.id}`}
                >
                  <div className="staff-booking-edit-section-heading">
                    <div>
                      <h3
                        id={`staff-booking-edit-requirements-title-${booking.id}`}
                      >
                        Dietary requirements and allergies
                      </h3>
                    </div>
                  </div>
                  {dietaryRequirements.length > 0 ? (
                    <RequirementsList
                      partyRequirements={dietaryRequirements}
                      onEdit={
                        saving
                          ? undefined
                          : (index) => openRequirementForm(index)
                      }
                      onRemove={
                        saving
                          ? undefined
                          : (index) =>
                              setDietaryRequirements((current) =>
                                current.filter(
                                  (_requirement, requirementIndex) =>
                                    requirementIndex !== index,
                                ),
                              )
                      }
                    />
                  ) : (
                    <p className="staff-booking-edit-hint">
                      No dietary requirements have been added.
                    </p>
                  )}
                  {requirementFormOpen ? (
                    <div className="staff-booking-edit-requirement-form">
                      <label
                        htmlFor={`staff-booking-edit-requirement-${booking.id}`}
                      >
                        Requirement description
                        <textarea
                          id={`staff-booking-edit-requirement-${booking.id}`}
                          className="form-control"
                          rows="3"
                          value={requirementDescription}
                          onChange={(event) =>
                            setRequirementDescription(event.target.value)
                          }
                          placeholder="For example, peanut allergy or vegetarian meal"
                          required
                          disabled={saving}
                        />
                      </label>
                      <label
                        className="staff-booking-edit-allergy-toggle"
                        htmlFor={`staff-booking-edit-allergy-${booking.id}`}
                      >
                        <input
                          id={`staff-booking-edit-allergy-${booking.id}`}
                          type="checkbox"
                          checked={requirementIsAllergy}
                          onChange={(event) =>
                            setRequirementIsAllergy(event.target.checked)
                          }
                          disabled={saving}
                        />
                        This is an allergy
                      </label>
                      <div className="staff-booking-edit-requirement-actions">
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={closeRequirementForm}
                          disabled={saving}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn staff-booking-edit-add-button"
                          onClick={saveRequirement}
                          disabled={saving || !requirementDescription.trim()}
                        >
                          {editingRequirementIndex === null
                            ? "Add requirement"
                            : "Save requirement"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn staff-booking-edit-add-button"
                      onClick={() => openRequirementForm()}
                      disabled={saving}
                    >
                      <i className="bi bi-plus-lg" aria-hidden="true" />
                      Add requirement
                    </button>
                  )}
                </section>

                {error && (
                  <p className="staff-booking-edit-error" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <footer className="modal-footer staff-booking-edit-footer">
                <button
                  type="button"
                  className="btn btn-outline-secondary py-2 px-3"
                  onClick={onClose}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn staff-booking-edit-save-button py-2 px-3"
                  disabled={saving || requirementFormOpen || !hasChanges}
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
