// MH-101 — helpers shared by the staff menus page and its slot dialog.

export const priceFormatter = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });

// Same rule as ensureFutureSlot in backend/src/services/menuService.js.
export function hasStarted(slot, now = Date.now()) {
  const start = new Date(`${slot.date}T${slot.startTime}`).getTime();
  return Number.isNaN(start) || now >= start;
}

export function shortTime(time) {
  return String(time ?? '').slice(0, 5);
}

export function formatTimeRange(startTime, duration) {
  const [hours, minutes] = String(startTime ?? '').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return shortTime(startTime);
  const end = hours * 60 + minutes + Number(duration || 0);
  const endTime = `${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  return `${shortTime(startTime)} – ${endTime}`;
}

export function readableDate(date) {
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

// 'YYYY-MM-DD' → readable local date (noon avoids timezone shifts).
export function readableDateKey(key) {
  return readableDate(new Date(`${key}T12:00:00`));
}

export function mealLabel(meal) {
  return meal === 'LUNCH' ? 'Lunch' : meal === 'DINNER' ? 'Dinner' : String(meal ?? '');
}

export function mealIcon(meal) {
  return meal === 'LUNCH' ? 'bi-sun' : 'bi-moon-stars';
}
