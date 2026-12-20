import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { api } from "../../api/client.js";
import HikeArrivalConfirmation from "../../components/HikeArrivalConfirmation.jsx";
import HikeCancellation, { isHikeNotStarted } from "../../components/HikeCancellation.jsx";
import { HikePartySummary } from "../../components/HikeParty.jsx";
import HikePartyEditor from "../../components/HikePartyEditor.jsx";
import PhotoHeroBackdrop from "../../components/PhotoHeroBackdrop.jsx";
import { fadeInUpOnMount, staggerContainerOnMount, staggerCard } from "../../motionPresets.js";
import "./MyHikes.css";

function formatDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

// MH-156: a registered hike that has not started yet is "Planned".
function getStatusBadge(hike) {
  if (hike.status === "RETURNED") return { label: "Returned", className: "returned" };
  if (hike.status === "CANCELLED") return { label: "Cancelled", className: "cancelled" };
  if (hike.status === "ONGOING") {
    return isHikeNotStarted(hike)
      ? { label: "Planned", className: "planned" }
      : { label: "Ongoing", className: "ongoing" };
  }
  return { label: hike.status, className: "ongoing" };
}

function HikeCard({ hike, onHikeUpdated }) {
  const badge = getStatusBadge(hike);
  const waypoints = Array.isArray(hike.waypoints) ? hike.waypoints : [];

  return (
    <motion.article
      {...staggerCard}
      className="my-hike-card"
      aria-labelledby={`my-hike-title-${hike.id}`}
    >
      <header className="my-hike-card-heading">
        <div className="my-hike-destination">
          <span className="my-hike-icon" aria-hidden="true">
            <i className="bi bi-geo-alt" />
          </span>
          <h2 id={`my-hike-title-${hike.id}`}>{hike.destination}</h2>
        </div>
        <span className={`my-hike-status my-hike-status--${badge.className}`}>
          {badge.label}
        </span>
      </header>

      {hike.route && (
        <div className="my-hike-route">
          <h3>Planned route</h3>
          <p>{hike.route}</p>
        </div>
      )}

      {waypoints.length > 0 && (
        <div className="my-hike-waypoints">
          <h3>Waypoints</h3>
          <ul>
            {waypoints.map((point, index) => (
              <li key={`${index}-${point}`}>
                <i className="bi bi-geo-alt" aria-hidden="true" /> {point}
              </li>
            ))}
          </ul>
        </div>
      )}

      <dl className="my-hike-times">
        <div>
          <dt><i className="bi bi-clock" aria-hidden="true" /> Departure</dt>
          <dd><time dateTime={hike.departureTime}>{formatDateTime(hike.departureTime)}</time></dd>
        </div>
        <div>
          <dt><i className="bi bi-clock-history" aria-hidden="true" /> Expected return</dt>
          <dd><time dateTime={hike.expectedReturnTime}>{formatDateTime(hike.expectedReturnTime)}</time></dd>
        </div>
      </dl>

      {/* MH-23: party size and known party members */}
      <HikePartySummary hike={hike} />

      {hike.status === "ONGOING" && (
        <div className="my-hike-actions">
          {/* MH-156: before departure the hike can only be cancelled; once it
              has started the hiker confirms their safe arrival (MH-22). */}
          {isHikeNotStarted(hike) ? (
            <>
              {/* MH-23: the party can be updated until the hike starts */}
              <HikePartyEditor hike={hike} onHikeUpdated={onHikeUpdated} />
              <HikeCancellation hike={hike} onHikeUpdated={onHikeUpdated} />
            </>
          ) : (
            <HikeArrivalConfirmation hike={hike} onHikeUpdated={onHikeUpdated} />
          )}
        </div>
      )}
    </motion.article>
  );
}

export default function MyHikes({ registrationAvailable = true }) {
  const [hikes, setHikes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadHikes() {
      try {
        const result = await api.get("/hikes/mine");
        if (!Array.isArray(result)) throw new Error("Unexpected response while loading hikes.");
        if (active) setHikes(result);
      } catch (requestError) {
        if (active) setError(requestError.message || "Could not load your hikes.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadHikes();
    return () => { active = false; };
  }, []);

  // Merge rather than replace: the close and cancel responses do not carry
  // the party (MH-23), which must stay visible on the card.
  function updateHike(updatedHike) {
    setHikes((current) => current.map((hike) =>
      hike.id === updatedHike.id ? { ...hike, ...updatedHike } : hike
    ));
  }

  return (
    <section className="my-hikes-page">
      <motion.header {...fadeInUpOnMount} className="my-hikes-hero photo-hero">
        <PhotoHeroBackdrop src="/images/hero-hiking-trail.jpg" />
        <div className="my-hikes-heading">
          <div className="photo-hero-copy">
            <span className="photo-hero-eyebrow">HIKING ACTIVITIES</span>
            <h1>My hikes</h1>
            <p>View your registered hikes, update your party or cancel planned ones, and confirm your safe arrival.</p>
          </div>
          {registrationAvailable && (
            <Link className="my-hikes-register" to="/hikes/new">
              <i className="bi bi-plus-lg" aria-hidden="true" /> Register a hike
            </Link>
          )}
        </div>
      </motion.header>

      {loading ? (
        <p className="my-hikes-state" role="status">Loading your hikes...</p>
      ) : error ? (
        <p className="form-error" role="alert">{error}</p>
      ) : hikes.length === 0 ? (
        <div className="my-hikes-state">
          <h2>No hikes registered yet.</h2>
          <p>Your registered hikes will appear here.</p>
        </div>
      ) : (
        <motion.div {...staggerContainerOnMount} className="my-hikes-list">
          {hikes.map((hike) => (
            <HikeCard key={hike.id} hike={hike} onHikeUpdated={updateHike} />
          ))}
        </motion.div>
      )}
    </section>
  );
}
