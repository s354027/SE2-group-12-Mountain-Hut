import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { addDays, dateKey, parseDateKey, startOfWeek } from './weekDates.js';
import { formatTimeRange, mealLabel } from './menuSlots.js';
import './Occupancy.css';

function formatDate(key) {
  return parseDateKey(key).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'short', year: 'numeric',
  });
}

function occupancyPercent(booked, total) {
  return total > 0 ? Math.min(100, Math.max(0, Math.round(booked / total * 100))) : 0;
}

function SeatProgress({ booked, total, remaining, label }) {
  const percent = occupancyPercent(booked, total);
  const level = total > 0 && remaining === 0 ? 'full' : percent >= 80 ? 'high' : 'normal';
  return (
    <div className="occupancy-seat-progress" data-level={level}>
      <div className="occupancy-seat-counts">
        <span><strong>{booked}</strong> booked / {total} seats</span>
        <span><strong>{remaining}</strong> remaining</span>
      </div>
      <progress
        className="occupancy-progress"
        max={Math.max(1, total)}
        value={Math.min(Math.max(0, booked), Math.max(0, total))}
        aria-label={label}
        aria-valuetext={`${booked} booked, ${remaining} remaining, ${total} total seats`}
      />
      <span className="occupancy-percent">{percent}% booked</span>
    </div>
  );
}

function PeriodSummary({ slots, view }) {
  const totals = slots.reduce((sum, slot) => ({
    total: sum.total + slot.totalSeats,
    booked: sum.booked + slot.bookedSeats,
    remaining: sum.remaining + slot.remainingSeats,
    full: sum.full + Number(slot.totalSeats > 0 && slot.remainingSeats === 0),
  }), { total: 0, booked: 0, remaining: 0, full: 0 });
  const metrics = [
    ['Meal slots', slots.length, `${totals.full} fully booked`],
    ['Booked seats', totals.booked, `of ${totals.total} total seats`],
    ['Remaining seats', totals.remaining, 'Across scheduled slots'],
    ['Occupancy', `${occupancyPercent(totals.booked, totals.total)}%`, 'Booked / total capacity'],
  ];
  return (
    <section className="occupancy-summary" aria-label={`${view} occupancy summary`}>
      <div className="occupancy-summary-heading">
        <h2>{view === 'week' ? 'Week overview' : 'Day overview'}</h2>
        <p>Capacity summed across meal slots, not unique seats or guests.</p>
      </div>
      <dl className="occupancy-metrics">
        {metrics.map(([label, value, note]) => (
          <div className="occupancy-metric" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            <dd className="occupancy-metric-note">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SlotCard({ slot }) {
  const full = slot.totalSeats > 0 && slot.remainingSeats === 0;
  const nearlyFull = !full && occupancyPercent(slot.bookedSeats, slot.totalSeats) >= 80;
  const tables = [...slot.tables].sort((a, b) => a.tableNumber - b.tableNumber);
  return (
    <article className="occupancy-card" data-full={full} aria-labelledby={`occupancy-slot-${slot.id}`}>
      <header className="occupancy-card-header">
        <div>
          <h3 id={`occupancy-slot-${slot.id}`}>
            {mealLabel(slot.meal)} · {formatTimeRange(slot.startTime, slot.duration)}
          </h3>
          <p>{slot.bookingCount} {slot.bookingCount === 1 ? 'booking' : 'bookings'}</p>
        </div>
        <div className="occupancy-badges">
          {full && <span className="occupancy-badge occupancy-badge-full">Full</span>}
          {slot.status !== 'CLOSED' && slot.totalSeats > 0 && !full && (
            <span className={`occupancy-badge ${nearlyFull ? 'occupancy-badge-high' : 'occupancy-badge-available'}`}>
              {nearlyFull ? 'Nearly full' : 'Available'}
            </span>
          )}
          {slot.status === 'CLOSED' && <span className="occupancy-badge">Closed</span>}
          {slot.totalSeats === 0 && <span className="occupancy-badge">No capacity</span>}
        </div>
      </header>
      <SeatProgress booked={slot.bookedSeats} total={slot.totalSeats}
        remaining={slot.remainingSeats} label="Slot occupancy" />
      <div className="occupancy-table-section">
        <h4>Table details <span className="occupancy-table-count">{tables.length}</span></h4>
        {tables.length === 0 ? <p>No tables assigned to this slot.</p> : (
          <ul className="occupancy-tables">
            {tables.map((table) => (
              <li key={table.id}>
                <div className="occupancy-table-heading">
                  <strong>Table {table.tableNumber}</strong>
                  {table.totalSeats > 0 && table.remainingSeats === 0 && (
                    <span className="occupancy-badge occupancy-badge-full">Full</span>
                  )}
                </div>
                <SeatProgress booked={table.bookedSeats} total={table.totalSeats}
                  remaining={table.remainingSeats} label={`Table ${table.tableNumber} occupancy`} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

export default function Occupancy() {
  const [view, setView] = useState('day');
  const [anchor, setAnchor] = useState(() => dateKey(new Date()));
  const [refresh, setRefresh] = useState(0);
  const [response, setResponse] = useState(null);
  const start = view === 'week' ? startOfWeek(parseDateKey(anchor)) : parseDateKey(anchor);
  const from = dateKey(start);
  const to = view === 'week' ? dateKey(addDays(start, 6)) : from;
  const requestKey = `${from}:${to}:${refresh}`;
  const current = response?.key === requestKey ? response : null;

  useEffect(() => {
    let active = true;
    async function loadOccupancy() {
      try {
        const result = await api.get(`/slots/occupancy?${new URLSearchParams({ from, to })}`);
        if (!Array.isArray(result)) throw new Error('Unexpected occupancy response.');
        if (active) setResponse({ key: requestKey, slots: result, error: '' });
      } catch (error) {
        if (active) setResponse({ key: requestKey, slots: [], error: error.message || 'Could not load occupancy.' });
      }
    }
    void loadOccupancy();
    return () => { active = false; };
  }, [from, to, requestKey]);

  function move(amount) {
    setAnchor((previous) => dateKey(addDays(parseDateKey(previous), amount * (view === 'week' ? 7 : 1))));
  }

  const days = Array.from({ length: view === 'week' ? 7 : 1 }, (_, index) => dateKey(addDays(start, index)));
  const slots = current?.slots ?? [];
  const rangeLabel = from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;

  return (
    <section className="occupancy-page">
      <header className="occupancy-header">
        <span className="occupancy-eyebrow">STAFF / DINING ROOM</span>
        <h1>Occupancy</h1>
        <p>Monitor booked seats, remaining capacity and table availability for each meal slot.</p>
      </header>

      <div className="occupancy-controls">
        <div className="occupancy-control-row">
          <div className="occupancy-view-switch" role="group" aria-label="Calendar view">
            <button type="button" aria-pressed={view === 'day'} onClick={() => setView('day')}>Day</button>
            <button type="button" aria-pressed={view === 'week'} onClick={() => setView('week')}>Week</button>
          </div>
          <label className="occupancy-date-label">
            Date
            <input type="date" value={anchor} onChange={(event) => {
              if (event.target.value) setAnchor(event.target.value);
            }} />
          </label>
          <button type="button" onClick={() => setAnchor(dateKey(new Date()))}>Today</button>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
        </div>
        <nav className="occupancy-period" aria-label="Occupancy date navigation">
          <button type="button" onClick={() => move(-1)} aria-label={`Previous ${view}`}>‹</button>
          <p aria-live="polite">{rangeLabel}</p>
          <button type="button" onClick={() => move(1)} aria-label={`Next ${view}`}>›</button>
        </nav>
      </div>

      <div className="occupancy-results" aria-busy={!current}>
        {current && !current.error && slots.length > 0 && <PeriodSummary slots={slots} view={view} />}
        {!current ? <p role="status">Loading occupancy...</p> : current.error ? (
          <div className="occupancy-error" role="alert">
            <p>{current.error}</p>
            <button type="button" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
          </div>
        ) : slots.length === 0 ? <p className="occupancy-empty">No slots scheduled for this {view}.</p> : (
          days.map((day) => {
            const dailySlots = slots.filter((slot) => slot.date === day)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));
            return (
              <section key={day} className="occupancy-day" aria-label={formatDate(day)}>
                <h2>{formatDate(day)}</h2>
                {dailySlots.length === 0 ? <p className="occupancy-empty">No slots scheduled for this day.</p> : (
                  <div className="occupancy-grid">
                    {dailySlots.map((slot) => <SlotCard key={slot.id} slot={slot} />)}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </section>
  );
}
