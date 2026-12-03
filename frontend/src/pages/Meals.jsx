import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { api } from '../api/client.js';
import MenuContent from '../components/menu/MenuContent.jsx';
import PhotoHeroBackdrop from '../components/PhotoHeroBackdrop.jsx';
import { fadeInUpOnMount, staggerContainerOnMount, staggerCard } from '../motionPresets.js';
import './Meals.css';

function localDateKey(day) {
  return [String(day.getFullYear()).padStart(4, '0'), String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0')].join('-');
}

function todayLocal() {
  return localDateKey(new Date());
}

function shiftDate(date, offset) {
  const day = new Date(`${date || todayLocal()}T12:00:00`);
  day.setDate(day.getDate() + offset);
  return localDateKey(day);
}

function formatDate(date) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(`${date}T12:00:00`));
}

function formatMealTime(startTime, duration) {
  const [hours, minutes] = startTime.split(':').map(Number);
  const end = hours * 60 + minutes + duration;
  const endTime = `${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  const days = Math.floor(end / 1440);
  return `${startTime.slice(0, 5)} – ${endTime}${days ? ` (+${days} day${days === 1 ? '' : 's'})` : ''}`;
}

const priceFormatter = new Intl.NumberFormat('en-IE', {
  style: 'currency', currency: 'EUR',
});

function MealCard({ slot }) {
  const meal = slot.meal === 'LUNCH' ? 'Lunch' : 'Dinner';
  return (
    <motion.article {...staggerCard} className="meals-card">
      <header className="meals-card-header">
        <span className={`meals-meal-icon meals-meal-icon--${slot.meal.toLowerCase()}`} aria-hidden="true">
          <i className={`bi ${slot.meal === 'LUNCH' ? 'bi-sun' : 'bi-moon-stars'}`} />
        </span>
        <div className="meals-card-info">
          <h3>{meal}</h3>
          <div className="meals-time">
            <i className="bi bi-clock" aria-hidden="true" />
            <span>{formatMealTime(slot.startTime, slot.duration)}</span>
          </div>
        </div>
      </header>
      {slot.menus.length === 0 ? (
        <div className="meals-menu">
          <h4>Menu</h4>
          <p className="meals-empty-menu">No menu published yet.</p>
        </div>
      ) : (
        <ul className="meals-menu-list">
          {slot.menus.map((menu, index) => (
            <li key={index} className="meals-menu">
              <div className="meals-menu-heading">
                <h4>{slot.menus.length > 1 ? `Menu ${index + 1}` : 'Menu'}</h4>
                {menu.price != null ? (
                  <span className="meals-price">{priceFormatter.format(Number(menu.price))}</span>
                ) : (
                  <span className="meals-muted meals-price-note">Price not specified</span>
                )}
              </div>
              <div className="meals-description">
                <MenuContent text={menu.description} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </motion.article>
  );
}

export default function Meals() {
  const [date, setDate] = useState(todayLocal);
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!date) return;
    let active = true;

    async function loadMeals() {
      setLoading(true);
      setError('');
      setSlots([]);
      try {
        const params = new URLSearchParams({ date });
        const result = await api.get(`/public/meal-details?${params}`);
        if (!Array.isArray(result)) throw new Error('Unexpected meal details response.');
        if (active) setSlots(result);
      } catch (requestError) {
        if (active) setError(requestError.message || 'Could not load meal details.');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadMeals();
    return () => { active = false; };
  }, [date]);

  function changeDate(value) {
    if (value === date) return;
    setDate(value);
    setSlots([]);
    setError('');
    setLoading(Boolean(value));
  }

  return (
    <div className="meals-page">
      <motion.header {...fadeInUpOnMount} className="meals-hero photo-hero">
        <PhotoHeroBackdrop src="/images/hero-dining-room.jpg" />
        <div className="photo-hero-copy">
          <span className="photo-hero-eyebrow">MEAL SERVICE</span>
          <h1>Meals</h1>
          <p>Discover our menus and serving times before planning your visit.</p>
        </div>
      </motion.header>
      <section className="meals-results" aria-labelledby="meals-results-title" aria-busy={Boolean(date && loading)}>
        <div className="meals-toolbar">
          <h2 id="meals-results-title">
            <i className="bi bi-calendar-week" aria-hidden="true" />
            {date ? formatDate(date) : 'Meal details'}
          </h2>
          <div className="meals-day-nav" role="group" aria-label="Day navigation">
            <button type="button" className="meals-pill meals-arrow"
              onClick={() => changeDate(shiftDate(date, -1))} aria-label="Previous day">
              <i className="bi bi-chevron-left" aria-hidden="true" />
            </button>
            <button type="button" className="meals-pill" aria-pressed={date === todayLocal()}
              onClick={() => changeDate(todayLocal())}>
              Today
            </button>
            <button type="button" className="meals-pill meals-arrow"
              onClick={() => changeDate(shiftDate(date, 1))} aria-label="Next day">
              <i className="bi bi-chevron-right" aria-hidden="true" />
            </button>
            <input id="meals-date" className="meals-date-input" type="date" value={date}
              aria-label="Select a date" onChange={(event) => changeDate(event.target.value)} />
          </div>
        </div>
        {!date ? (
          <p className="meals-state" role="status">Select a date to see the meals served at the hut.</p>
        ) : loading ? (
          <p className="meals-state" role="status">Loading meal details…</p>
        ) : error ? (
          <div className="meals-state meals-error" role="alert">
            <p>{error}</p>
          </div>
        ) : slots.length === 0 ? (
          <p className="meals-state" role="status">No meals scheduled for this date. Please choose another day.</p>
        ) : (
          <motion.div {...staggerContainerOnMount} className="meals-grid">
            {slots.map((slot, index) => (
              <MealCard key={`${slot.date}-${slot.startTime}-${slot.meal}-${index}`} slot={slot} />
            ))}
          </motion.div>
        )}
      </section>
    </div>
  );
}
