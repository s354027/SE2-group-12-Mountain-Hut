// MH-166 (MH-25 "Access emergency details"): warden-only emergency details
// of a hike, with a printable / copyable summary for rescue services.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import EmergencyDetailsModal, {
  buildEmergencySummary,
  describeEmergencyStatus,
  formatOverdue,
} from '../src/pages/staff/EmergencyDetailsModal.jsx';

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

function emergencyDetails(overrides = {}) {
  return {
    hikeId: 7,
    status: 'ONGOING',
    destination: 'Rifugio Quintino Sella',
    route: 'via the Chiaretto lake',
    waypoints: ['Viso Mozzo', 'Colle del Viso'],
    departureTime: '2030-07-14T06:00:00.000Z',
    expectedReturnTime: '2030-07-14T14:35:00.000Z',
    isOverdue: true,
    overdueMinutes: 205,
    generatedAt: '2030-07-14T18:00:00.000Z',
    hiker: {
      id: 1,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@test.it',
      phone: '+39 333 1234567',
      notes: 'registered mountain guide',
      emergencyContact: 'Charles Babbage +39 333 7654321',
    },
    party: {
      partySize: 4,
      members: [
        { id: 11, firstName: 'Grace', lastName: 'Hopper', phone: '+39 333 1111111' },
        { id: 12, firstName: 'Alan', lastName: 'Turing', phone: null },
      ],
    },
    alerts: [
      { id: 21, level: 2, createdAt: '2030-07-14T16:35:00.000Z' },
      { id: 22, level: 3, createdAt: '2030-07-14T17:35:00.000Z' },
    ],
    ...overrides,
  };
}

function renderModal(props = {}) {
  const onClose = vi.fn();
  render(
    <EmergencyDetailsModal hikeId={7} hikerName="Ada Lovelace" onClose={onClose} {...props} />,
  );
  return { onClose };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => jsonResponse(200, emergencyDetails())));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('helpers', () => {
  test.each([
    [205, '3h 25m'],
    [45, '45m'],
    [120, '2h'],
    [0, ''],
    [null, ''],
  ])('formatOverdue(%j) is %j', (minutes, expected) => {
    expect(formatOverdue(minutes)).toBe(expected);
  });

  test('describes the status of the hike', () => {
    expect(describeEmergencyStatus(emergencyDetails())).toBe('Overdue by 3h 25m');
    expect(describeEmergencyStatus(emergencyDetails({ isOverdue: false, overdueMinutes: 0 })))
      .toBe('Not overdue');
    expect(describeEmergencyStatus(emergencyDetails({ status: 'RETURNED' }))).toBe('Returned safely');
    expect(describeEmergencyStatus(emergencyDetails({ status: 'CANCELLED' }))).toBe('Cancelled');
  });

  test('builds a plain-text summary with every emergency detail', () => {
    const summary = buildEmergencySummary(emergencyDetails());

    expect(summary).toContain('EMERGENCY DETAILS');
    expect(summary).toContain('Status: Overdue by 3h 25m');
    expect(summary).toContain('Name: Ada Lovelace');
    expect(summary).toContain('Phone: +39 333 1234567');
    expect(summary).toContain('Email: ada@test.it');
    expect(summary).toContain('Emergency contact: Charles Babbage +39 333 7654321');
    expect(summary).toContain('Notes: registered mountain guide');
    expect(summary).toContain('Destination: Rifugio Quintino Sella');
    expect(summary).toContain('Route: via the Chiaretto lake');
    expect(summary).toContain('Intermediate points: Viso Mozzo, Colle del Viso');
    expect(summary).toContain('Time overdue: 3h 25m');
    expect(summary).toContain('Party size (including the hiker): 4');
    expect(summary).toContain('- Grace Hopper (+39 333 1111111)');
    expect(summary).toContain('- Alan Turing');
    expect(summary).toContain('- 2h overdue alert');
    expect(summary).toContain('- 3h overdue alert');
  });

  test('falls back to explicit placeholders when information is missing', () => {
    const summary = buildEmergencySummary(emergencyDetails({
      route: null,
      waypoints: [],
      isOverdue: false,
      overdueMinutes: 0,
      hiker: { id: 1, firstName: 'Ada', lastName: 'Lovelace', email: null, phone: null },
      party: { partySize: null, members: [] },
      alerts: [],
    }));

    expect(summary).toContain('Phone: Not provided');
    expect(summary).toContain('Emergency contact: Not provided');
    expect(summary).toContain('Notes: None');
    expect(summary).toContain('Route: Not provided');
    expect(summary).toContain('Intermediate points: None specified');
    expect(summary).toContain('Time overdue: Not overdue');
    expect(summary).toContain('Party size (including the hiker): Not provided');
    expect(summary).toContain('Known members: None provided');
    expect(summary).toContain('No alerts generated yet');
  });
});

describe('EmergencyDetailsModal', () => {
  test('loads and shows the emergency details of the hike', async () => {
    renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Emergency details: Ada Lovelace' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading emergency details');

    expect(await within(dialog).findByText('Overdue by 3h 25m')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      '/api/hikes/7/emergency',
      expect.objectContaining({ credentials: 'include' }),
    );

    expect(within(dialog).getByRole('link', { name: '+39 333 1234567' }))
      .toHaveAttribute('href', 'tel:+39 333 1234567');
    expect(within(dialog).getByRole('link', { name: 'ada@test.it' }))
      .toHaveAttribute('href', 'mailto:ada@test.it');
    expect(within(dialog).getByText('Charles Babbage +39 333 7654321')).toBeInTheDocument();
    expect(within(dialog).getByText('registered mountain guide')).toBeInTheDocument();
    expect(within(dialog).getByText('Rifugio Quintino Sella')).toBeInTheDocument();
    expect(within(dialog).getByText('via the Chiaretto lake')).toBeInTheDocument();
    expect(within(dialog).getByText('Viso Mozzo, Colle del Viso')).toBeInTheDocument();
    expect(within(dialog).getByText('3h 25m')).toBeInTheDocument();
    expect(within(dialog).getByText('4 (including the hiker)')).toBeInTheDocument();
    expect(within(dialog).getByText('Only 3 of 4 people are known by name.')).toBeInTheDocument();
    expect(within(dialog).getByText('Grace Hopper (+39 333 1111111)')).toBeInTheDocument();
    expect(within(dialog).getByText('Alan Turing')).toBeInTheDocument();
    expect(within(dialog).getByText(/^2h overdue alert/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^3h overdue alert/)).toBeInTheDocument();
  });

  test('shows placeholders when party and alerts are missing', async () => {
    fetch.mockImplementation(() => jsonResponse(200, emergencyDetails({
      isOverdue: false,
      overdueMinutes: 0,
      party: { partySize: null, members: [] },
      alerts: [],
    })));
    renderModal();

    expect(await screen.findByText('No other party members provided.')).toBeInTheDocument();
    expect(screen.getByText('No alerts generated yet.')).toBeInTheDocument();
    expect(screen.getAllByText('Not overdue').length).toBeGreaterThan(0);
  });

  test('shows the error and retries loading', async () => {
    fetch
      .mockImplementationOnce(() => jsonResponse(403, { error: 'Forbidden: Insufficient permissions' }))
      .mockImplementationOnce(() => jsonResponse(200, emergencyDetails()));
    renderModal();

    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden: Insufficient permissions');
    expect(screen.getByRole('button', { name: /copy summary/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Overdue by 3h 25m')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('copies the summary to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderModal();

    await screen.findByText('Overdue by 3h 25m');
    fireEvent.click(screen.getByRole('button', { name: /copy summary/i }));

    expect(await screen.findByText('Summary copied to the clipboard.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(buildEmergencySummary(emergencyDetails()));
  });

  test('reports when the summary cannot be copied', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderModal();

    await screen.findByText('Overdue by 3h 25m');
    fireEvent.click(screen.getByRole('button', { name: /copy summary/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy the summary');
  });

  test('prints the summary', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderModal();

    await screen.findByText('Overdue by 3h 25m');
    expect(document.body).toHaveClass('emergency-printing');
    fireEvent.click(screen.getByRole('button', { name: /print/i }));

    expect(print).toHaveBeenCalledTimes(1);
  });

  test('closes with the close buttons and with Escape', async () => {
    const { onClose } = renderModal();
    await screen.findByText('Overdue by 3h 25m');

    const [headerClose, footerClose] = screen.getAllByRole('button', { name: 'Close' });
    fireEvent.click(headerClose);
    fireEvent.click(footerClose);
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  test('closes with a backdrop click (MH-210)', async () => {
    const { onClose } = renderModal();
    await screen.findByText('Overdue by 3h 25m');

    fireEvent.mouseDown(screen.getByRole('dialog'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('shows a placeholder for a missing or invalid date (MH-210)', async () => {
    fetch.mockImplementation(() => jsonResponse(200, emergencyDetails({
      departureTime: null,
      expectedReturnTime: 'not-a-date',
    })));
    renderModal();

    await screen.findByText('Overdue by 3h 25m');

    expect(screen.getAllByText('Not provided')).toHaveLength(2);
  });

  test.each(['RETURNED', 'CANCELLED'])(
    'reflects a %s status in the status class (MH-210)',
    async (status) => {
      fetch.mockImplementation(() => jsonResponse(200, emergencyDetails({ status })));
      renderModal();

      await screen.findByText(status === 'RETURNED' ? 'Returned safely' : 'Cancelled');

      expect(document.querySelector('.emergency-details-status'))
        .toHaveClass(`emergency-details-status--${status.toLowerCase()}`);
    },
  );

  test('reports when the clipboard API is unavailable (MH-210)', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    renderModal();

    await screen.findByText('Overdue by 3h 25m');
    fireEvent.click(screen.getByRole('button', { name: /copy summary/i }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Could not copy the summary');
  });
});
