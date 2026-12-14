import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/client.js";
import "./EmergencyDetailsModal.css";

// MH-166 (MH-25 "Access emergency details"): warden-only view of an
// (overdue) hike with everything that can be useful to rescue services:
// hiker contacts, notes and emergency contact, route, timing, time overdue,
// party members (MH-23) and the history of overdue alerts (MH-24).
// The data comes from GET /api/hikes/:id/emergency (MH-162) and can be
// printed or copied to the clipboard as a plain-text summary.

const NOT_PROVIDED = "Not provided";

function formatDateTime(value) {
  if (value === null || value === undefined || value === "") return NOT_PROVIDED;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return NOT_PROVIDED;

  return date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function textOrDefault(value, fallback = NOT_PROVIDED) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function fullName(person) {
  return [person?.firstName, person?.lastName].filter(Boolean).join(" ");
}

/** "3h 25m", "45m", "2h" from a number of minutes overdue. */
export function formatOverdue(minutes) {
  const total = Number(minutes);
  if (!Number.isFinite(total) || total <= 0) return "";

  const hours = Math.floor(total / 60);
  const rest = Math.floor(total % 60);
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

const STATUS_DESCRIPTIONS = {
  RETURNED: "Returned safely",
  CANCELLED: "Cancelled",
};

/** Human readable state of the hike, e.g. "Overdue by 3h 25m". */
export function describeEmergencyStatus(details) {
  if (STATUS_DESCRIPTIONS[details?.status]) return STATUS_DESCRIPTIONS[details.status];
  if (details?.isOverdue) return `Overdue by ${formatOverdue(details.overdueMinutes)}`;
  return "Not overdue";
}

function partySizeText(party) {
  return party?.partySize ? String(party.partySize) : NOT_PROVIDED;
}

function memberText(member) {
  const name = fullName(member) || "Unnamed member";
  return member?.phone ? `${name} (${member.phone})` : name;
}

function alertText(alert) {
  return `${alert.level}h overdue alert, ${formatDateTime(alert.createdAt)}`;
}

/**
 * Plain-text summary of the emergency details, ready to be pasted in a
 * message or read over the phone to rescue services.
 */
export function buildEmergencySummary(details) {
  const hiker = details?.hiker ?? {};
  const party = details?.party ?? {};
  const members = Array.isArray(party.members) ? party.members : [];
  const waypoints = Array.isArray(details?.waypoints) ? details.waypoints : [];
  const alerts = Array.isArray(details?.alerts) ? details.alerts : [];

  const lines = [
    "EMERGENCY DETAILS - MOUNTAIN HUT",
    `Status: ${describeEmergencyStatus(details)}`,
    "",
    "HIKER",
    `Name: ${fullName(hiker) || NOT_PROVIDED}`,
    `Phone: ${textOrDefault(hiker.phone)}`,
    `Email: ${textOrDefault(hiker.email)}`,
    `Emergency contact: ${textOrDefault(hiker.emergencyContact)}`,
    `Notes: ${textOrDefault(hiker.notes, "None")}`,
    "",
    "HIKE",
    `Destination: ${textOrDefault(details?.destination)}`,
    `Route: ${textOrDefault(details?.route)}`,
    `Intermediate points: ${waypoints.length > 0 ? waypoints.join(", ") : "None specified"}`,
    `Planned departure: ${formatDateTime(details?.departureTime)}`,
    `Expected return: ${formatDateTime(details?.expectedReturnTime)}`,
    `Time overdue: ${details?.isOverdue ? formatOverdue(details.overdueMinutes) : "Not overdue"}`,
    "",
    "PARTY",
    `Party size (including the hiker): ${partySizeText(party)}`,
  ];

  if (members.length > 0) {
    lines.push("Known members:");
    members.forEach((member) => lines.push(`- ${memberText(member)}`));
  } else {
    lines.push("Known members: None provided");
  }

  lines.push("", "ALERT HISTORY");
  if (alerts.length > 0) {
    alerts.forEach((alert) => lines.push(`- ${alertText(alert)}`));
  } else {
    lines.push("No alerts generated yet");
  }

  lines.push("", `Generated at: ${formatDateTime(details?.generatedAt)}`);

  return lines.join("\n");
}

function statusClassName(details) {
  if (details.status === "RETURNED") return "returned";
  if (details.status === "CANCELLED") return "cancelled";
  return details.isOverdue ? "overdue" : "ok";
}

function DetailRow({ label, children }) {
  return (
    <div className="emergency-details-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export default function EmergencyDetailsModal({ hikeId, hikerName, onClose }) {
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState({ type: "", message: "" });
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const titleId = `emergency-details-title-${hikeId}`;

  const loadDetails = useCallback(async (isActive = () => true) => {
    setLoading(true);
    setError("");

    try {
      const result = await api.get(`/hikes/${hikeId}/emergency`);
      if (isActive()) setDetails(result);
    } catch (requestError) {
      if (isActive()) {
        setError(requestError.message || "Could not load the emergency details.");
      }
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [hikeId]);

  useEffect(() => {
    let active = true;
    void loadDetails(() => active);
    return () => {
      active = false;
    };
  }, [loadDetails]);

  useEffect(() => {
    // "emergency-printing" lets the print stylesheet show only this summary.
    document.body.classList.add("modal-open", "emergency-printing");
    closeButtonRef.current?.focus();

    return () => document.body.classList.remove("modal-open", "emergency-printing");
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape") onCloseRef.current();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function handleCopy() {
    if (!details) return;

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard not available");
      }
      await navigator.clipboard.writeText(buildEmergencySummary(details));
      setCopyFeedback({ type: "success", message: "Summary copied to the clipboard." });
    } catch {
      setCopyFeedback({
        type: "error",
        message: "Could not copy the summary: use Print or copy the details manually.",
      });
    }
  }

  const hiker = details?.hiker ?? {};
  const party = details?.party ?? {};
  const members = Array.isArray(party.members) ? party.members : [];
  const waypoints = Array.isArray(details?.waypoints) ? details.waypoints : [];
  const alerts = Array.isArray(details?.alerts) ? details.alerts : [];
  const listedPeople = members.length + 1;

  return (
    <>
      <div className="modal-backdrop fade show emergency-details-backdrop" aria-hidden="true" />
      <div
        className="modal fade show d-block emergency-details-modal"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content">
            <header className="modal-header">
              <div>
                <span className="emergency-details-eyebrow">FOR RESCUE SERVICES</span>
                <h2 className="modal-title fs-5" id={titleId}>
                  Emergency details{hikerName ? `: ${hikerName}` : ""}
                </h2>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="btn-close"
                aria-label="Close"
                onClick={onClose}
              />
            </header>

            <div className="modal-body emergency-details-body">
              {loading ? (
                <p role="status" className="emergency-details-message">
                  Loading emergency details...
                </p>
              ) : error ? (
                <div className="emergency-details-message">
                  <p role="alert" className="emergency-details-error">{error}</p>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={() => void loadDetails()}
                  >
                    Retry
                  </button>
                </div>
              ) : details && (
                <>
                  <p
                    className={`emergency-details-status emergency-details-status--${statusClassName(details)}`}
                  >
                    <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" />{" "}
                    <span>{describeEmergencyStatus(details)}</span>
                    <span className="emergency-details-generated">
                      Updated at {formatDateTime(details.generatedAt)}
                    </span>
                  </p>

                  <section className="emergency-details-section" aria-labelledby={`${titleId}-hiker`}>
                    <h3 id={`${titleId}-hiker`}>Hiker</h3>
                    <dl>
                      <DetailRow label="Name">{fullName(hiker) || NOT_PROVIDED}</DetailRow>
                      <DetailRow label="Phone">
                        {hiker.phone ? <a href={`tel:${hiker.phone}`}>{hiker.phone}</a> : NOT_PROVIDED}
                      </DetailRow>
                      <DetailRow label="Email">
                        {hiker.email ? <a href={`mailto:${hiker.email}`}>{hiker.email}</a> : NOT_PROVIDED}
                      </DetailRow>
                      <DetailRow label="Emergency contact">{textOrDefault(hiker.emergencyContact)}</DetailRow>
                      <DetailRow label="Notes">{textOrDefault(hiker.notes, "None")}</DetailRow>
                    </dl>
                  </section>

                  <section className="emergency-details-section" aria-labelledby={`${titleId}-hike`}>
                    <h3 id={`${titleId}-hike`}>Planned hike</h3>
                    <dl>
                      <DetailRow label="Destination">{textOrDefault(details.destination)}</DetailRow>
                      <DetailRow label="Route">{textOrDefault(details.route)}</DetailRow>
                      <DetailRow label="Intermediate points">
                        {waypoints.length > 0 ? waypoints.join(", ") : "None specified"}
                      </DetailRow>
                      <DetailRow label="Planned departure">{formatDateTime(details.departureTime)}</DetailRow>
                      <DetailRow label="Expected return">{formatDateTime(details.expectedReturnTime)}</DetailRow>
                      <DetailRow label="Time overdue">
                        {details.isOverdue ? formatOverdue(details.overdueMinutes) : "Not overdue"}
                      </DetailRow>
                    </dl>
                  </section>

                  <section className="emergency-details-section" aria-labelledby={`${titleId}-party`}>
                    <h3 id={`${titleId}-party`}>Party</h3>
                    <dl>
                      <DetailRow label="Party size">
                        {party.partySize
                          ? `${party.partySize} (including the hiker)`
                          : NOT_PROVIDED}
                      </DetailRow>
                    </dl>
                    {party.partySize > listedPeople && (
                      <p className="emergency-details-hint">
                        Only {listedPeople} of {party.partySize} people are known by name.
                      </p>
                    )}
                    {members.length > 0 ? (
                      <ul className="emergency-details-list">
                        {members.map((member, index) => (
                          <li key={member.id ?? index}>{memberText(member)}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="emergency-details-hint">No other party members provided.</p>
                    )}
                  </section>

                  <section className="emergency-details-section" aria-labelledby={`${titleId}-alerts`}>
                    <h3 id={`${titleId}-alerts`}>Alert history</h3>
                    {alerts.length > 0 ? (
                      <ul className="emergency-details-list">
                        {alerts.map((alert) => (
                          <li key={alert.id ?? alert.level}>{alertText(alert)}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="emergency-details-hint">No alerts generated yet.</p>
                    )}
                  </section>
                </>
              )}
            </div>

            <footer className="modal-footer emergency-details-footer">
              {copyFeedback.message && (
                <p
                  className={`emergency-details-feedback emergency-details-feedback--${copyFeedback.type}`}
                  role={copyFeedback.type === "error" ? "alert" : "status"}
                >
                  {copyFeedback.message}
                </p>
              )}
              <button type="button" className="btn btn-outline-secondary" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => window.print()}
                disabled={!details}
              >
                <i className="bi bi-printer" aria-hidden="true" /> Print
              </button>
              <button
                type="button"
                className="btn emergency-details-copy"
                onClick={() => void handleCopy()}
                disabled={!details}
              >
                <i className="bi bi-clipboard" aria-hidden="true" /> Copy summary
              </button>
            </footer>
          </div>
        </div>
      </div>
    </>
  );
}
