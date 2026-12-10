import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { api } from "../../api/client.js";
import PhotoHeroBackdrop from "../../components/PhotoHeroBackdrop.jsx";
import { HikePartyFields, buildPartyPayload, emptyParty } from "../../components/HikeParty.jsx";
import { fadeInUpOnMount, navHover } from "../../motionPresets.js";
import "./RegisterHike.css";

const SUGGESTED_HIKES = [
  {
    id: "quintino-sella",
    label: "Rifugio Quintino Sella",
    destination: "Rifugio Quintino Sella",
    route: "via the Chiaretto lake",
    waypoints: ["Viso Mozzo"],
  },
  {
    id: "gastaldi",
    label: "Rifugio Gastaldi",
    destination: "Rifugio Gastaldi",
    route: "Pian della Mussa - Rifugio Gastaldi",
    waypoints: ["Lago delle Rocce"],
  },
];

function toLocalDateTimeValue(timestamp) {
  const date = new Date(timestamp);
  const localDate = new Date(timestamp - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

export default function RegisterHike() {
  const navigate = useNavigate();
  const [destination, setDestination] = useState("");
  const [route, setRoute] = useState("");
  const [waypoints, setWaypoints] = useState("");
  const [selectedHikeId, setSelectedHikeId] = useState("");
  const [departureTime, setDepartureTime] = useState("");
  const [expectedReturnTime, setExpectedReturnTime] = useState("");
  // MH-23: optional party size and partial list of known party members.
  const [party, setParty] = useState(emptyParty);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [earliestDeparture] = useState(() =>
    toLocalDateTimeValue(Date.now() + 60_000),
  );

  function handleSuggestedHikeChange(event) {
    const hike = SUGGESTED_HIKES.find(({ id }) => id === event.target.value);
    setSelectedHikeId(event.target.value);
    if (!hike) {
      clearForm();
      return;
    }

    setDestination(hike.destination);
    setRoute(hike.route);
    setWaypoints(hike.waypoints.join("\n"));
  }

  function clearForm() {
    setDestination("");
    setRoute("");
    setWaypoints("");
  }

  const BackButton = ({ onClick }) => (
    <motion.button {...navHover} className="btn back-button" type="button" onClick={onClick}>
      <span className="back-arrow" aria-hidden="true">&larr;</span>
      <span className="back-text">My Hikes</span>
    </motion.button>
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const normalizedDestination = destination.trim();
    if (!normalizedDestination) {
      setError("Destination is required.");
      return;
    }

    const departure = new Date(departureTime);
    const expectedReturn = new Date(expectedReturnTime);
    if (
      !departureTime ||
      Number.isNaN(departure.getTime()) ||
      !expectedReturnTime ||
      Number.isNaN(expectedReturn.getTime())
    ) {
      setError("Enter valid departure and expected return date and time.");
      return;
    }
    if (departure.getTime() <= Date.now()) {
      setError("Departure must be in the future.");
      return;
    }
    if (expectedReturn <= departure) {
      setError("Expected return must be after departure.");
      return;
    }

    const partyResult = buildPartyPayload(party);
    if (partyResult.error) {
      setError(partyResult.error);
      return;
    }

    const payload = {
      destination: normalizedDestination,
      route: route.trim() || null,
      waypoints: waypoints
        .split("\n")
        .map((point) => point.trim())
        .filter(Boolean),
      departureTime: departure.toISOString(),
      expectedReturnTime: expectedReturn.toISOString(),
      // The party is sent only when the hiker gave its size (MH-23).
      ...(partyResult.party.partySize !== null ? partyResult.party : {}),
    };

    setIsSubmitting(true);
    try {
      await api.post("/hikes", payload);
      navigate("/hikes", { replace: true });
    } catch (requestError) {
      setError(requestError.message || "Could not register the hike.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="register-hikes-page">
      <section className="back-button-container">
        <BackButton onClick={() => navigate(-1)} />
      </section>
      <motion.header {...fadeInUpOnMount} className="register-hikes-hero photo-hero">
        <PhotoHeroBackdrop src="/images/hero-hiking-trail.jpg" />
        <div className="register-hikes-heading">
          <div className="photo-hero-copy">
            <span className="photo-hero-eyebrow">HIKING ACTIVITIES</span>
            <h1>Hike Registration</h1>
            <p>Register your planned hike and your party before departure.</p>
          </div>
        </div>
      </motion.header>

      <form className="register-hike-form" onSubmit={handleSubmit}>
        <div className="register-hike-field">
          <label className="form-label" htmlFor="hike-suggestion">
            Choose a predefined hike
          </label>
          <select
            className="form-select"
            id="hike-suggestion"
            value={selectedHikeId}
            onChange={handleSuggestedHikeChange}
          >
            <option value=""></option>
            {SUGGESTED_HIKES.map((hike) => (
              <option key={hike.id} value={hike.id}>
                {hike.label}
              </option>
            ))}
          </select>
        </div>

        <div className="register-hike-field">
          <label className="form-label" htmlFor="hike-destination">
            Destination *
          </label>
          <input
            className="form-control"
            id="hike-destination"
            name="destination"
            value={destination}
            onChange={(event) => {
              setSelectedHikeId("");
              setDestination(event.target.value);
            }}
            placeholder="Rifugio Gastaldi"
            required
            maxLength={255}
          />
        </div>

        <div className="register-hike-field">
          <label className="form-label" htmlFor="hike-route">
            Route
          </label>
          <textarea
            className="form-control"
            id="hike-route"
            name="route"
            value={route}
            onChange={(event) => {
              setSelectedHikeId("");
              setRoute(event.target.value);
            }}
            placeholder="Describe the planned route"
            rows={3}
          />
        </div>

        <div className="register-hike-field">
          <label className="form-label" htmlFor="hike-waypoints">
            Intermediate passage points
          </label>
          <textarea
            className="form-control"
            id="hike-waypoints"
            name="waypoints"
            value={waypoints}
            onChange={(event) => {
              setSelectedHikeId("");
              setWaypoints(event.target.value);
            }}
            placeholder={"Enter one point per line, e.g. \nViso Mozzo"}
            rows={3}
          />
        </div>

        <div className="register-hike-times">
          <div className="register-hike-field">
            <label className="form-label" htmlFor="hike-departure">
              Planned departure *
            </label>
            <input
              className="form-control"
              id="hike-departure"
              name="departureTime"
              type="datetime-local"
              min={earliestDeparture}
              value={departureTime}
              onChange={(event) => setDepartureTime(event.target.value)}
              required
            />
          </div>
          <div className="register-hike-field">
            <label className="form-label" htmlFor="hike-return">
              Expected return *
            </label>
            <input
              className="form-control"
              id="hike-return"
              name="expectedReturnTime"
              type="datetime-local"
              min={departureTime || earliestDeparture}
              value={expectedReturnTime}
              onChange={(event) => setExpectedReturnTime(event.target.value)}
              required
            />
          </div>
        </div>

        <HikePartyFields
          value={party}
          onChange={setParty}
          disabled={isSubmitting}
          idPrefix="register-hike-party"
        />

        {error && (
          <p className="form-error m-0" role="alert">
            {error}
          </p>
        )}

        <div className="register-hike-actions m-0">
          <motion.button
            {...navHover}
            className="btn-secondary"
            type="button"
            onClick={() => navigate("/hikes")}
            disabled={isSubmitting}
          >
            Cancel
          </motion.button>
          <motion.button {...navHover} className="btn-primary" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Registering..." : "Register hike"}
          </motion.button>
        </div>
      </form>
    </section>
  );
}
