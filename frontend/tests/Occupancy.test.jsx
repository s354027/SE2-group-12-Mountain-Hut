import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Occupancy from '../src/pages/staff/Occupancy.jsx';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../src/api/client.js', () => ({ api: { get } }));

// Wednesday; use a local calendar date so tests work in any time zone.
const DATE = '2030-07-17';
const dayRequest = (date = DATE) => `/slots/occupancy?from=${date}&to=${date}`;

function table(id, totalSeats, bookedSeats) {
  return { id, tableNumber: id, totalSeats, bookedSeats, remainingSeats: totalSeats - bookedSeats };
}

function slot(first = 2, second = 3, overrides = {}) {
  const bookedSeats = first + second;
  return {
    id: 1, date: DATE, startTime: '12:00:00', duration: 60,
    meal: 'LUNCH', status: 'OPEN', totalSeats: 10,
    bookedSeats, remainingSeats: 10 - bookedSeats,
    bookingCount: bookedSeats === 0 ? 0 : 2,
    tables: [table(1, 4, first), table(2, 6, second)],
    ...overrides,
  };
}

async function findSlot() {
  return screen.findByRole('article', { name: 'Lunch · 12:00 – 13:00' });
}

function expectProgress(scope, name, booked, total, remaining) {
  const progress = within(scope).getByRole('progressbar', { name });
  expect(progress).toHaveAttribute('value', String(booked));
  expect(progress).toHaveAttribute('max', String(total));
  expect(progress).toHaveAttribute('aria-valuetext',
    `${booked} booked, ${remaining} remaining, ${total} total seats`);
}

describe('Occupancy page (MH-180)', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2030, 6, 17, 12));
    get.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders the page, loading state and empty schedule', async () => {
    get.mockResolvedValue([]);
    render(<Occupancy />);

    expect(screen.getByRole('heading', { name: 'Occupancy', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Date')).toHaveValue(DATE);
    expect(screen.getByRole('status')).toHaveTextContent('Loading occupancy');
    expect(await screen.findByText('No slots scheduled for this day.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(dayRequest());
  });

  it('renders an empty slot with zero occupancy and all seats remaining', async () => {
    get.mockResolvedValue([slot(0, 0)]);
    render(<Occupancy />);

    const card = await findSlot();
    expect(within(card).getByText('0 bookings')).toBeInTheDocument();
    expect(within(card).getByText('Available')).toBeInTheDocument();
    expectProgress(card, 'Slot occupancy', 0, 10, 10);
    expectProgress(card, 'Table 1 occupancy', 0, 4, 4);
    expectProgress(card, 'Table 2 occupancy', 0, 6, 6);
    expect(within(card).queryByText('Full')).not.toBeInTheDocument();
  });

  it('renders a partial slot, its table details and the day summary', async () => {
    get.mockResolvedValue([slot()]);
    render(<Occupancy />);

    const card = await findSlot();
    expect(within(card).getByText('2 bookings')).toBeInTheDocument();
    expect(within(card).getByText('Table 1')).toBeInTheDocument();
    expect(within(card).getByText('Table 2')).toBeInTheDocument();
    expect(within(card).getAllByText('50% booked')).toHaveLength(3);
    expectProgress(card, 'Slot occupancy', 5, 10, 5);
    expectProgress(card, 'Table 1 occupancy', 2, 4, 2);
    expectProgress(card, 'Table 2 occupancy', 3, 6, 3);
    const summary = screen.getByRole('region', { name: 'day occupancy summary' });
    expect(within(summary).getByText('Day overview')).toBeInTheDocument();
    expect(within(summary).getByText('of 10 total seats')).toBeInTheDocument();
    expect(within(summary).getByText('50%')).toBeInTheDocument();
  });

  it('renders Full badges and complete progress bars for a fully booked slot', async () => {
    get.mockResolvedValue([slot(4, 6)]);
    render(<Occupancy />);

    const card = await findSlot();
    expect(card).toHaveAttribute('data-full', 'true');
    expect(within(card).getAllByText('Full')).toHaveLength(3);
    expect(within(card).queryByText('Available')).not.toBeInTheDocument();
    expectProgress(card, 'Slot occupancy', 10, 10, 0);
    expectProgress(card, 'Table 1 occupancy', 4, 4, 0);
    expectProgress(card, 'Table 2 occupancy', 6, 6, 0);
    expect(screen.getByText('1 fully booked')).toBeInTheDocument();
  });

  it('shows Nearly full at 80% without marking the entire slot as Full', async () => {
    get.mockResolvedValue([slot(4, 4)]);
    render(<Occupancy />);

    const card = await findSlot();
    expect(card).toHaveAttribute('data-full', 'false');
    expect(within(card).getByText('Nearly full')).toBeInTheDocument();
    // Table 1 is full, but the slot still has two free seats.
    expect(within(card).getAllByText('Full')).toHaveLength(1);
    expectProgress(card, 'Slot occupancy', 8, 10, 2);
  });

  it('navigates between days and returns to today', async () => {
    get.mockResolvedValue([]);
    render(<Occupancy />);
    await screen.findByText('No slots scheduled for this day.');

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(dayRequest('2030-07-18')));
    expect(screen.getByLabelText('Date')).toHaveValue('2030-07-18');
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(dayRequest()));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2030-07-20' } });
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(dayRequest('2030-07-20')));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(dayRequest()));
    await screen.findByText('No slots scheduled for this day.');
  });

  it('requests Monday to Sunday in week view and moves by seven days', async () => {
    get.mockResolvedValue([]);
    render(<Occupancy />);
    await screen.findByText('No slots scheduled for this day.');

    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByText('No slots scheduled for this week.');
    expect(get).toHaveBeenLastCalledWith('/slots/occupancy?from=2030-07-15&to=2030-07-21');
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/slots/occupancy?from=2030-07-22&to=2030-07-28'));
    await screen.findByText('No slots scheduled for this week.');

    fireEvent.click(screen.getByRole('button', { name: 'Day' }));
    expect(screen.getByRole('button', { name: 'Day' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(dayRequest('2030-07-24')));
  });

  it('sorts same-day slots by start time (MH-210)', async () => {
    get.mockResolvedValue([
      slot(0, 0, { id: 2, startTime: '18:00:00', meal: 'DINNER' }),
      slot(0, 0, { id: 1, startTime: '12:00:00', meal: 'LUNCH' }),
    ]);
    render(<Occupancy />);

    await findSlot();
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Lunch · 12:00 – 13:00',
      'Dinner · 18:00 – 19:00',
    ]);
  });

  it('shows an API error and reloads successfully on Retry', async () => {
    get.mockRejectedValueOnce(new Error('Could not load occupancy.'))
      .mockResolvedValueOnce([slot()]);
    render(<Occupancy />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load occupancy.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await findSlot()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('refreshes the current period and displays updated occupancy', async () => {
    get.mockResolvedValueOnce([slot(0, 0)]).mockResolvedValueOnce([slot(4, 6)]);
    render(<Occupancy />);
    expectProgress(await findSlot(), 'Slot occupancy', 0, 10, 10);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expectProgress(screen.getByRole('article'), 'Slot occupancy', 10, 10, 0));
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(dayRequest());
  });
});
