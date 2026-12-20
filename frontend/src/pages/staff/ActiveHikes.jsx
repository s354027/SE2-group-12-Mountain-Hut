import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { api } from "../../api/client.js";
import { HikePartySummary } from "../../components/HikeParty.jsx";
import { useAuth } from "../../auth/AuthContext.jsx";
import EmergencyDetailsModal from "./EmergencyDetailsModal.jsx";
import { fadeInUpOnMount, staggerContainerOnMount, staggerCard } from "../../motionPresets.js";
import "./ActiveHikes.css";

const DUE_SOON_THRESHOLD_MS = 30 * 60 * 1000;
const HIKES_PER_PAGE = 2;
const REFRESH_INTERVAL_MS = 60 * 1000;
// MH-156: hikes that have not started yet (planned) are told apart
// from the ones in progress (on the trail) and from overdue ones (MH-24).
const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "planned", label: "Planned" },
  { value: "on-trail", label: "On the trail" },
  { value: "overdue", label: "Overdue" },
];
// Display order of the groups when every hike is shown: the most urgent first.
const GROUP_ORDER = { overdue: 0, "on-trail": 1, planned: 2, unknown: 3 };
const EMPTY_FILTER_MESSAGES = {
  planned: "No planned hikes right now.",
  "on-trail": "No hikes are currently on the trail.",
  overdue: "No overdue hikes right now.",
};

function toTimestamp(value) {
  if (value === null || value === undefined || value === "") return Number.NaN;

  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

function formatDateTime(value) {
  const timestamp = toTimestamp(value);
  if (!Number.isFinite(timestamp)) return "Invalid date and time";

  return new Date(timestamp).toLocaleString('en-GB', {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatDuration(ms) {
  const totalMinutes = Math.max(1, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

/**
 * Status of a registered (not yet closed) hike at time `now`:
 * - planned: the departure time is still in the future;
 * - overdue: the expected return time has passed;
 * - on-trail: the hike has started and is not overdue
 *   (labelled "Due soon" in the last 30 minutes before the expected return).
 * A missing departure time is treated as already departed.
 */
export function getHikeStatus(hike, now) {
  const departure = toTimestamp(hike.departureTime);
  if (Number.isFinite(departure) && departure > now) {
    return { key: "planned", label: "Planned", className: "planned" };
  }

  const expectedReturn = toTimestamp(hike.expectedReturnTime);
  if (!Number.isFinite(expectedReturn)) {
    return { key: "unknown", label: "Unknown", className: "unknown" };
  }

  const timeRemaining = expectedReturn - now;
  if (timeRemaining < 0) {
    return {
      key: "overdue",
      label: "Overdue",
      className: "overdue",
      overdueBy: formatDuration(-timeRemaining),
    };
  }
  if (timeRemaining < DUE_SOON_THRESHOLD_MS) {
    return { key: "on-trail", label: "Due soon", className: "due-soon" };
  }
  return { key: "on-trail", label: "On the trail", className: "on-trail" };
}

function getHikerName(hiker) {
  const name = [hiker?.firstName, hiker?.lastName].filter(Boolean).join(" ");
  return name || "Hiker details unavailable";
}

function timestampOrLast(value) {
  const timestamp = toTimestamp(value);
  return Number.isFinite(timestamp) ? timestamp : Number.POSITIVE_INFINITY;
}

// Planned hikes are ordered by departure, the others by expected return.
function getSortTimestamp(hike, statusKey) {
  return statusKey === "planned"
    ? timestampOrLast(hike.departureTime)
    : timestampOrLast(hike.expectedReturnTime);
}

export default function ActiveHikes() {
  const [hikes, setHikes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [now, setNow] = useState(() => Date.now());
  // MH-166: hike whose emergency details are open (warden only, MH-25).
  const [emergencyHike, setEmergencyHike] = useState(null);
  const { user } = useAuth() ?? {};
  const isWarden = user?.role === "WARDEN";

  useEffect(() => {
    let isMounted = true;
    let requestPending = false;

    async function loadHikes() {
      if (requestPending) return;
      requestPending = true;

      try {
        const result = await api.get("/hikes/active");
        if (!Array.isArray(result)) {
          throw new Error("Unexpected response while loading active hikes.");
        }
        if (isMounted) {
          setHikes(result);
          setError("");
        }
      } catch (requestError) {
        if (isMounted) {
          setError(requestError.message || "Could not load active hikes.");
        }
      } finally {
        requestPending = false;
        if (isMounted) setLoading(false);
      }
    }

    void loadHikes();
    const intervalId = window.setInterval(() => {
      void loadHikes();
    }, REFRESH_INTERVAL_MS);

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const hikesWithStatus = hikes.map((hike) => ({
    hike,
    status: getHikeStatus(hike, now),
  }));
  const statusCounts = hikesWithStatus.reduce(
    (counts, { status }) => {
      if (status.key in counts) counts[status.key] += 1;
      return counts;
    },
    { planned: 0, "on-trail": 0, overdue: 0 },
  );
  const visibleHikes = hikesWithStatus
    .filter(({ status }) => statusFilter === "all" || status.key === statusFilter)
    .sort(
      (first, second) =>
        GROUP_ORDER[first.status.key] - GROUP_ORDER[second.status.key] ||
        getSortTimestamp(first.hike, first.status.key) -
          getSortTimestamp(second.hike, second.status.key),
    );
  const pageCount = Math.ceil(visibleHikes.length / HIKES_PER_PAGE);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, Math.max(pageCount, 1)));
  }, [pageCount]);

  const pageNumber = Math.min(currentPage, Math.max(pageCount, 1));
  const pageHikes = visibleHikes.slice(
    (pageNumber - 1) * HIKES_PER_PAGE,
    pageNumber * HIKES_PER_PAGE,
  );

  return (
    <section className="active-hikes-page">
      <motion.header {...fadeInUpOnMount} className="active-hikes-heading">
        <div>
          <span className="active-hikes-eyebrow">STAFF MONITORING</span>
          <h1>Active hikes</h1>
          <p>
            Review planned and ongoing hikes and their expected return
            times.
          </p>
        </div>
        {!loading && !error && (
          <span className="active-hikes-count">
            {visibleHikes.length} {visibleHikes.length === 1 ? "hike" : "hikes"}
          </span>
        )}
      </motion.header>

      {loading ? (
        <p className="active-hikes-message" role="status">
          Loading active hikes...
        </p>
      ) : error ? (
        <p className="active-hikes-message active-hikes-error" role="alert">
          {error}
        </p>
      ) : hikes.length === 0 ? (
        <p className="active-hikes-message">
          There are no active hikes to display.
        </p>
      ) : (
        <>
          <div className="active-hikes-toolbar">
            <div
              className="active-hike-filters"
              role="group"
              aria-label="Filter hikes by status"
            >
              {STATUS_FILTERS.map((filter) => {
                const count =
                  filter.value === "all"
                    ? hikes.length
                    : statusCounts[filter.value];
                const showCount = filter.value !== "all" && count > 0;

                return (
                  <button
                    className={`active-hike-filter active-hike-filter--${filter.value}`}
                    type="button"
                    key={filter.value}
                    aria-pressed={statusFilter === filter.value}
                    onClick={() => {
                      setStatusFilter(filter.value);
                      setCurrentPage(1);
                    }}
                  >
                    {filter.label}
                    {showCount ? ` (${count})` : ""}
                  </button>
                );
              })}
            </div>
          </div>

          {visibleHikes.length === 0 ? (
            <div
              className="active-hikes-message active-hikes-filter-empty"
              role="status"
            >
              <p>{EMPTY_FILTER_MESSAGES[statusFilter]}</p>
              <button
                type="button"
                className="active-hikes-show-all"
                onClick={() => setStatusFilter("all")}
              >
                Show all hikes
              </button>
            </div>
          ) : (
            <>
              <motion.ul {...staggerContainerOnMount} className="active-hikes-list">
                {pageHikes.map(({ hike, status }) => {
                  return (
                    <li key={hike.id}>
                      <motion.article
                        {...staggerCard}
                        className={`active-hike-card active-hike-card--${status.key}`}
                        aria-label={`${getHikerName(hike.hiker)}: ${status.label}`}
                      >
                        <header className="active-hike-card-heading">
                          <div className="active-hike-identity">
                            <div className="active-hike-identity-label">
                              <span className="active-hike-label">HIKER</span>
                            </div>
                            <h2>{getHikerName(hike.hiker)}</h2>
                          </div>
                          <div className="active-hike-return">
                            <span>Expected return</span>
                            <time dateTime={hike.expectedReturnTime}>
                              {formatDateTime(hike.expectedReturnTime)}
                            </time>
                            <span
                              className={`active-hike-status active-hike-status--${status.className}`}
                            >
                              {status.label}
                            </span>
                            {status.overdueBy && (
                              <span className="active-hike-overdue-by">
                                Overdue by {status.overdueBy}
                              </span>
                            )}
                          </div>
                        </header>

                        <dl className="active-hike-details">
                          <div>
                            <dt>Destination</dt>
                            <dd>{hike.destination}</dd>
                          </div>
                          <div>
                            <dt>Planned departure</dt>
                            <dd>
                              <time dateTime={hike.departureTime}>
                                {formatDateTime(hike.departureTime)}
                              </time>
                            </dd>
                          </div>
                        </dl>

                        <section className="active-hike-route">
                          <h3>Route</h3>
                          <p>{hike.route || "No route provided."}</p>
                        </section>

                        <section className="active-hike-waypoints">
                          <h3>Intermediate points</h3>
                          {Array.isArray(hike.waypoints) &&
                          hike.waypoints.length > 0 ? (
                            <ul>
                              {hike.waypoints.map((waypoint, index) => (
                                <li key={`${waypoint}-${index}`}>{waypoint}</li>
                              ))}
                            </ul>
                          ) : (
                            <p>None specified.</p>
                          )}
                        </section>

                        {/* MH-23: who is taking part in the hike */}
                        <HikePartySummary hike={hike} className="active-hike-party" />

                        {/* MH-25: emergency details for rescue services */}
                        {isWarden && (
                          <div className="active-hike-actions">
                            <button
                              type="button"
                              className={`active-hike-emergency-button${status.key === "overdue" ? " active-hike-emergency-button--urgent" : ""}`}
                              onClick={() =>
                                setEmergencyHike({
                                  id: hike.id,
                                  hikerName: getHikerName(hike.hiker),
                                })
                              }
                            >
                              <i className="bi bi-life-preserver" aria-hidden="true" />{" "}
                              Emergency details
                            </button>
                          </div>
                        )}
                      </motion.article>
                    </li>
                  );
                })}
              </motion.ul>
              {pageCount > 1 && (
                <nav
                  className="active-hike-pagination"
                  aria-label="Active hikes pages"
                >
                  <ul className="pagination justify-content-end">
                    <li
                      className={`page-item${pageNumber === 1 ? " disabled" : ""}`}
                    >
                      <button
                        className="page-link"
                        type="button"
                        aria-label="Previous page"
                        onClick={() => setCurrentPage(pageNumber - 1)}
                        disabled={pageNumber === 1}
                      >
                        <span aria-hidden="true">&lt;</span>
                      </button>
                    </li>
                    {Array.from({ length: pageCount }, (_, index) => {
                      const page = index + 1;
                      const isCurrentPage = page === pageNumber;

                      return (
                        <li
                          className={`page-item${isCurrentPage ? " active" : ""}`}
                          key={page}
                        >
                          <button
                            className="page-link"
                            type="button"
                            aria-current={isCurrentPage ? "page" : undefined}
                            onClick={() => setCurrentPage(page)}
                          >
                            {page}
                          </button>
                        </li>
                      );
                    })}
                    <li
                      className={`page-item${pageNumber === pageCount ? " disabled" : ""}`}
                    >
                      <button
                        className="page-link"
                        type="button"
                        aria-label="Next page"
                        onClick={() => setCurrentPage(pageNumber + 1)}
                        disabled={pageNumber === pageCount}
                      >
                        <span aria-hidden="true">&gt;</span>
                      </button>
                    </li>
                  </ul>
                </nav>
              )}
            </>
          )}
        </>
      )}

      {isWarden && emergencyHike && (
        <EmergencyDetailsModal
          hikeId={emergencyHike.id}
          hikerName={emergencyHike.hikerName}
          onClose={() => setEmergencyHike(null)}
        />
      )}
    </section>
  );
}
