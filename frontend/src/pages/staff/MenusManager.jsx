import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import MenuSlotModal from './MenuSlotModal.jsx';
import { addDays, dateKey, startOfWeek } from './weekDates.js';
import {
  formatTimeRange, hasStarted, mealIcon, mealLabel, readableDate, readableDateKey, shortTime,
} from './menuSlots.js';
import './MenusManager.css';

// MH-101 — staff page to define the menus of each slot (user story MH-10).
// The week's slots are listed here; each slot opens MenuSlotModal.

function sortSlots(a, b) {
  return a.date.localeCompare(b.date) || String(a.startTime).localeCompare(String(b.startTime));
}

function StatusChip({ slot }) {
  if (hasStarted(slot)) return <span className="menus-chip menus-chip--past">Past</span>;
  const open = slot.status === 'OPEN';
  return <span className={`menus-chip ${open ? 'menus-chip--open' : 'menus-chip--closed'}`}>{open ? 'Open' : 'Closed'}</span>;
}

export default function MenusManager() {
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [calendarAnchor, setCalendarAnchor] = useState(() => new Date());
  const [selectedSlotId, setSelectedSlotId] = useState(null);

  const loadSlots = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setSlots(await api.get('/slots'));
    } catch (err) {
      setLoadError(err.message || 'Could not load the slots.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const closeModal = useCallback(() => setSelectedSlotId(null), []);

  const selectedSlot = slots.find((slot) => slot.id === selectedSlotId) ?? null;

  const weekStart = startOfWeek(calendarAnchor);
  const periodStart = dateKey(weekStart);
  const periodEnd = dateKey(addDays(weekStart, 6));
  const visibleSlots = slots
    .filter((slot) => slot.date >= periodStart && slot.date <= periodEnd)
    .slice()
    .sort(sortSlots);
  const days = [...new Set(visibleSlots.map((slot) => slot.date))];
  const isCurrentWeek = periodStart === dateKey(startOfWeek(new Date()));

  function moveWeek(direction) {
    setCalendarAnchor((current) => addDays(current, direction * 7));
  }

  return (
    <section className="menus-page" aria-labelledby="menus-title">
      <header className="menus-heading">
        <span className="menus-eyebrow">MEAL SERVICE</span>
        <h1 id="menus-title">Menus</h1>
        <p>Choose a slot to write or reuse its menu. Menus can be changed until the slot starts.</p>
      </header>

      <div className="menus-toolbar">
        <div className="menus-week-range">
          <i className="bi bi-calendar-week" aria-hidden="true" />
          <strong>{`${readableDate(weekStart)} – ${readableDate(addDays(weekStart, 6))}`}</strong>
        </div>
        <div className="menus-week-nav" role="group" aria-label="Week navigation">
          <button type="button" className="menus-pill" onClick={() => moveWeek(-1)} aria-label="Previous week">
            <i className="bi bi-chevron-left" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menus-pill"
            aria-pressed={isCurrentWeek}
            onClick={() => setCalendarAnchor(new Date())}
          >
            This week
          </button>
          <button type="button" className="menus-pill" onClick={() => moveWeek(1)} aria-label="Next week">
            <i className="bi bi-chevron-right" aria-hidden="true" />
          </button>
        </div>
      </div>

      {loading && <p className="menus-message">Loading slots...</p>}
      {loadError && (
        <div role="alert" className="menus-message menus-message--error">
          {loadError}{' '}
          <button type="button" className="menus-link" onClick={loadSlots}>Retry</button>
        </div>
      )}

      {!loading && !loadError && visibleSlots.length === 0 && (
        <p className="menus-message">No slots scheduled for this week. Use the arrows to browse another week.</p>
      )}

      {!loadError && days.length > 0 && (
        <div className="menus-days">
          {days.map((day) => (
            <section key={day} className="menus-day" aria-label={readableDateKey(day)}>
              <h2 className="menus-day-heading">{readableDateKey(day)}</h2>
              <ul className="menus-slot-list">
                {visibleSlots.filter((slot) => slot.date === day).map((slot) => {
                  const started = hasStarted(slot);
                  return (
                    <li key={slot.id} className={`menus-slot${started ? ' menus-slot--past' : ''}`}>
                      <span className={`menus-meal-icon menus-meal-icon--${String(slot.meal).toLowerCase()}`} aria-hidden="true">
                        <i className={`bi ${mealIcon(slot.meal)}`} />
                      </span>
                      <div className="menus-slot-info">
                        <span className="menus-slot-name">
                          <strong>{mealLabel(slot.meal)}</strong>
                          <StatusChip slot={slot} />
                        </span>
                        <span className="menus-slot-time">
                          <i className="bi bi-clock" aria-hidden="true" /> {formatTimeRange(slot.startTime, slot.duration)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`menus-btn menus-btn-sm ${started ? 'menus-btn-outline' : 'menus-btn-primary'}`}
                        aria-label={`Manage menu ${slot.date} ${shortTime(slot.startTime)} ${slot.meal}`}
                        onClick={() => setSelectedSlotId(slot.id)}
                      >
                        {started ? 'View menu' : 'Manage menu'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {selectedSlot && (
        <MenuSlotModal
          key={selectedSlot.id}
          slot={selectedSlot}
          onClose={closeModal}
          onSlotStarted={loadSlots}
        />
      )}
    </section>
  );
}
