import { afterEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ActiveHikes from '../src/pages/staff/ActiveHikes.jsx';

// MH-166: the role of the logged-in staff member decides whether the
// "Emergency details" action is shown. No user by default.
const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../src/auth/AuthContext.jsx', () => ({
  useAuth: () => ({ user: auth.user }),
}));

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

afterEach(() => {
  auth.user = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('loads and displays active hike details', async () => {
  const hike = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Rifugio Gastaldi',
    route: 'Via the Chiaretto lake',
    waypoints: ['Viso Mozzo'],
    departureTime: '2030-07-14T06:00:00.000Z',
    expectedReturnTime: '2030-07-14T18:00:00.000Z',
  };
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, [hike]));
  vi.stubGlobal('fetch', fetchMock);
  const { container } = render(<ActiveHikes />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading active hikes');
  expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
  expect(screen.getByText('Rifugio Gastaldi')).toBeInTheDocument();
  expect(screen.getByText('Via the Chiaretto lake')).toBeInTheDocument();
  expect(screen.getByText('Viso Mozzo')).toBeInTheDocument();
  expect(
    screen.queryByRole('navigation', { name: 'Active hikes pages' }),
  ).not.toBeInTheDocument();
  expect(
    container.querySelector('time[datetime="2030-07-14T18:00:00.000Z"]'),
  ).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/hikes/active',
    expect.objectContaining({ credentials: 'include' }),
  );
});

test('refreshes active hikes every minute', async () => {
  let refreshHikes;
  vi.spyOn(window, 'setInterval').mockImplementation((callback, delay) => {
    if (delay === 60_000) refreshHikes = callback;
    return 1;
  });
  vi.spyOn(window, 'clearInterval').mockImplementation(() => {});

  const firstHike = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Rifugio Gastaldi',
    expectedReturnTime: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  const refreshedHike = {
    ...firstHike,
    hiker: { firstName: 'Grace', lastName: 'Hopper' },
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(200, [firstHike]))
    .mockResolvedValueOnce(jsonResponse(200, [refreshedHike]));
  vi.stubGlobal('fetch', fetchMock);
  render(<ActiveHikes />);

  expect(
    await screen.findByRole('heading', { name: 'Ada Lovelace' }),
  ).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(refreshHikes).toEqual(expect.any(Function));

  await act(async () => {
    refreshHikes();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(
    screen.getByRole('heading', { name: 'Grace Hopper' }),
  ).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('shows an empty state when there are no active hikes', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [])));
  render(<ActiveHikes />);

  expect(
    await screen.findByText('There are no active hikes to display.'),
  ).toBeInTheDocument();
});

test('shows an error when the active hikes request fails', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        jsonResponse(500, { error: 'Failed to retrieve active hikes' }),
      ),
  );
  render(<ActiveHikes />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Failed to retrieve active hikes',
  );
});

test('paginates two hikes at a time, filters by status and orders by expected return', async () => {
  const now = Date.now();
  const hikes = [
    {
      id: 1,
      hiker: { firstName: 'Alex', lastName: 'Track' },
      destination: 'Mount A',
      expectedReturnTime: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: 2,
      hiker: { firstName: 'Blair', lastName: 'Soon' },
      destination: 'Lake B',
      expectedReturnTime: new Date(now + 10 * 60 * 1000).toISOString(),
    },
    {
      id: 3,
      hiker: { firstName: 'Casey', lastName: 'Late' },
      destination: 'Ridge C',
      expectedReturnTime: new Date(now - 5 * 60 * 1000).toISOString(),
    },
  ];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, hikes)));
  render(<ActiveHikes />);

  expect(
    await screen.findByRole('heading', { name: 'Casey Late' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /due soon/i })).not.toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Filter hikes by status' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  expect(
    screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
  ).toEqual(['Casey Late', 'Blair Soon']);
  expect(
    screen.getByRole('button', { name: '1' }),
  ).toHaveAttribute('aria-current', 'page');

  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

  expect(screen.getByRole('heading', { name: 'Alex Track' })).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Casey Late' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: '2' }),
  ).toHaveAttribute('aria-current', 'page');

  // MH-156: "due soon" hikes are still on the trail, with their own badge.
  fireEvent.click(screen.getByRole('button', { name: 'On the trail (2)' }));

  expect(
    screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
  ).toEqual(['Blair Soon', 'Alex Track']);
  expect(screen.queryByRole('heading', { name: 'Casey Late' })).not.toBeInTheDocument();
  expect(screen.getByText('2 hikes')).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'Blair Soon: Due soon' })).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'Alex Track: On the trail' })).toBeInTheDocument();
  expect(
    screen.queryByRole('navigation', { name: 'Active hikes pages' }),
  ).not.toBeInTheDocument();
});

test('shows a status-specific empty state with a shortcut back to all hikes', async () => {
  const hike = {
    id: 1,
    hiker: { firstName: 'Alex', lastName: 'Track' },
    destination: 'Mount A',
    expectedReturnTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [hike])));
  render(<ActiveHikes />);

  await screen.findByRole('heading', { name: 'Alex Track' });
  fireEvent.click(screen.getByRole('button', { name: 'Overdue' }));

  expect(await screen.findByText('No overdue hikes right now.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show all hikes' }));

  expect(screen.getByRole('heading', { name: 'Alex Track' })).toBeInTheDocument();
});

// Additional helper for controlling periodic refreshes without waiting.

function mockHikeIntervals() {
  const callbacks = new Map();

  vi.spyOn(window, 'setInterval').mockImplementation(
    (callback, delay) => {
      callbacks.set(delay, callback);
      return delay;
    },
  );

  const clearIntervalMock = vi.spyOn(window, 'clearInterval')
    .mockImplementation(() => {});

  return {
    refresh: () => callbacks.get(60_000)(),
    updateClock: () => callbacks.get(30_000)(),
    clearIntervalMock,
  };
}

// INVALID RETURN TIMES AND MISSING HIKER DETAILS

test.each([null, undefined, '', 'invalid-date'])(
  'handles invalid expected return times (%j)',
  async (expectedReturnTime) => {
    const hikes = [
      {
        id: 1,
        hiker: null,
        destination: 'Unknown return hike',
        expectedReturnTime,
        departureTime: 'invalid-date',
        route: null,
        waypoints: 'invalid-waypoints',
      },
      {
        id: 2,
        hiker: { firstName: 'Ada', lastName: 'Lovelace' },
        destination: 'Valid return hike',
        expectedReturnTime: new Date(
          Date.now() + 120 * 60 * 1000,
        ).toISOString(),
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, hikes)),
    );

    render(<ActiveHikes />);

    const heading = await screen.findByRole('heading', {
      name: 'Hiker details unavailable',
    });

    const card = heading.closest('article');

    expect(within(card).getAllByText('Invalid date and time'))
      .toHaveLength(2);

    expect(within(card).getByText('No route provided.'))
      .toBeInTheDocument();

    expect(within(card).getByText('None specified.'))
      .toBeInTheDocument();

    // Invalid return times must be sorted after valid ones.
    expect(
      screen.getAllByRole('heading', { level: 2 })
        .map(element => element.textContent),
    ).toEqual([
      'Ada Lovelace',
      'Hiker details unavailable',
    ]);

    expect(screen.getByText('2 hikes'))
      .toBeInTheDocument();

    // Hikes with an unknown return status are not on the trail.
    fireEvent.click(screen.getByRole('button', {
      name: 'On the trail (1)',
    }));

    expect(screen.getByRole('heading', {
      name: 'Ada Lovelace',
    })).toBeInTheDocument();

    expect(screen.queryByRole('heading', {
      name: 'Hiker details unavailable',
    })).not.toBeInTheDocument();

    expect(screen.getByText('1 hike'))
      .toBeInTheDocument();
  },
);

// EMPTY ON-TRACK FILTER

test('shows an empty state when no hikes are on the trail', async () => {
  const hike = {
    id: 1,
    hiker: { firstName: 'Mario', lastName: 'Rossi' },
    destination: 'Mount A',
    expectedReturnTime: new Date(
      Date.now() - 60 * 60 * 1000,
    ).toISOString(),
  };

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(jsonResponse(200, [hike])),
  );

  render(<ActiveHikes />);

  await screen.findByRole('heading', {
    name: 'Mario Rossi',
  });

  fireEvent.click(screen.getByRole('button', {
    name: 'On the trail',
  }));

  expect(screen.getByRole('status'))
    .toHaveTextContent('No hikes are currently on the trail.');

  expect(screen.getByText('0 hikes'))
    .toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', {
    name: 'Show all hikes',
  }));

  expect(screen.getByRole('heading', {
    name: 'Mario Rossi',
  })).toBeInTheDocument();

  expect(screen.getByRole('button', {
    name: 'All',
  })).toHaveAttribute('aria-pressed', 'true');
});

// UNEXPECTED API RESPONSE

test.each([null, {}, { hikes: [] }])(
  'rejects invalid active hikes response formats (%j)',
  async (data) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, data)),
    );

    render(<ActiveHikes />);

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(
        'Unexpected response while loading active hikes.',
      );

    expect(screen.queryByRole('status'))
      .not.toBeInTheDocument();

    expect(screen.queryByRole('article'))
      .not.toBeInTheDocument();
  },
);

// FALLBACK ERROR

test('displays a fallback error for requests without an error message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue({}),
  );

  render(<ActiveHikes />);

  expect(await screen.findByRole('alert'))
    .toHaveTextContent('Could not load active hikes.');

  expect(screen.queryByRole('status'))
    .not.toBeInTheDocument();
});

// PAGINATION CONTROLS

test('supports previous page and direct page selection', async () => {
  const now = Date.now();

  const hikes = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1,
    hiker: { firstName: `Hiker ${index + 1}` },
    destination: `Destination ${index + 1}`,
    expectedReturnTime: new Date(
      now + (index + 1) * 60 * 60 * 1000,
    ).toISOString(),
  }));

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(jsonResponse(200, hikes)),
  );

  render(<ActiveHikes />);

  await screen.findByRole('heading', { name: 'Hiker 1' });

  const pagination = screen.getByRole('navigation', {
    name: 'Active hikes pages',
  });

  const previous = within(pagination).getByRole('button', {
    name: 'Previous page',
  });

  const next = within(pagination).getByRole('button', {
    name: 'Next page',
  });

  expect(previous).toBeDisabled();
  expect(next).toBeEnabled();

  // Jump directly to the last page.
  fireEvent.click(within(pagination).getByRole('button', {
    name: '3',
  }));

  expect(screen.getByRole('heading', {
    name: 'Hiker 5',
  })).toBeInTheDocument();

  expect(previous).toBeEnabled();
  expect(next).toBeDisabled();

  expect(within(pagination).getByRole('button', {
    name: '3',
  })).toHaveAttribute('aria-current', 'page');

  // Return to the previous page.
  fireEvent.click(previous);

  expect(screen.getByRole('heading', {
    name: 'Hiker 3',
  })).toBeInTheDocument();

  expect(screen.getByRole('heading', {
    name: 'Hiker 4',
  })).toBeInTheDocument();

  expect(within(pagination).getByRole('button', {
    name: '2',
  })).toHaveAttribute('aria-current', 'page');

  expect(next).toBeEnabled();

  fireEvent.click(within(pagination).getByRole('button', {
    name: '1',
  }));

  expect(screen.getByRole('heading', {
    name: 'Hiker 1',
  })).toBeInTheDocument();

  expect(previous).toBeDisabled();

  // Pagination must not trigger additional backend requests.
  expect(fetch).toHaveBeenCalledTimes(1);
});

// PERIODIC STATUS UPDATE

test('updates return status filters as time passes', async () => {
  const initialTime = Date.now();

  const clock = vi.spyOn(Date, 'now')
    .mockReturnValue(initialTime);

  const { updateClock } = mockHikeIntervals();

  const hike = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Mount A',
    expectedReturnTime: new Date(
      initialTime + 40 * 60 * 1000,
    ).toISOString(),
  };

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(jsonResponse(200, [hike])),
  );

  render(<ActiveHikes />);

  await screen.findByRole('heading', {
    name: 'Ada Lovelace',
  });

  expect(screen.getByRole('article', { name: 'Ada Lovelace: On the trail' }))
    .toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', {
    name: 'On the trail (1)',
  }));

  // Advance into the "due soon" interval: still on the trail, new badge.
  clock.mockReturnValue(initialTime + 20 * 60 * 1000);

  await act(async () => {
    updateClock();
  });

  expect(screen.getByRole('article', { name: 'Ada Lovelace: Due soon' }))
    .toBeInTheDocument();

  // Advance beyond the expected return time.
  clock.mockReturnValue(initialTime + 41 * 60 * 1000);

  await act(async () => {
    updateClock();
  });

  expect(screen.getByRole('status'))
    .toHaveTextContent('No hikes are currently on the trail.');

  expect(screen.getByRole('button', {
    name: 'On the trail',
  })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', {
    name: 'Overdue (1)',
  }));

  expect(screen.getByRole('heading', {
    name: 'Ada Lovelace',
  })).toBeInTheDocument();

  expect(screen.getByText('1 hike'))
    .toBeInTheDocument();

  // Status changes are calculated locally.
  expect(fetch).toHaveBeenCalledTimes(1);
});

// OVERLAPPING REQUESTS

test('prevents overlapping periodic refresh requests', async () => {
  const { refresh } = mockHikeIntervals();

  let resolveRequest;

  const fetchMock = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => {
      resolveRequest = resolve;
    }))
    .mockResolvedValueOnce(jsonResponse(200, []));

  vi.stubGlobal('fetch', fetchMock);

  render(<ActiveHikes />);

  expect(screen.getByRole('status'))
    .toHaveTextContent('Loading active hikes...');

  await act(async () => {
    refresh();
    refresh();
  });

  // Refreshes are ignored while the first request is pending.
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const hike = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Mount A',
    expectedReturnTime: new Date(
      Date.now() + 60 * 60 * 1000,
    ).toISOString(),
  };

  await act(async () => {
    resolveRequest(await jsonResponse(200, [hike]));
  });

  expect(screen.getByRole('heading', {
    name: 'Ada Lovelace',
  })).toBeInTheDocument();

  // A new refresh is allowed after the request completes.
  await act(async () => {
    refresh();
  });

  expect(screen.getByText(
    'There are no active hikes to display.',
  )).toBeInTheDocument();

  expect(fetchMock).toHaveBeenCalledTimes(2);
});

// RECOVERY AFTER REFRESH FAILURE

test('recovers from a failed periodic refresh', async () => {
  const { refresh } = mockHikeIntervals();

  const hike = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Mount A',
    expectedReturnTime: new Date(
      Date.now() + 60 * 60 * 1000,
    ).toISOString(),
  };

  const fetchMock = vi.fn()
    .mockResolvedValueOnce(jsonResponse(200, [hike]))
    .mockRejectedValueOnce(new Error('Refresh failed'))
    .mockResolvedValueOnce(jsonResponse(200, [hike]));

  vi.stubGlobal('fetch', fetchMock);

  render(<ActiveHikes />);

  await screen.findByRole('heading', {
    name: 'Ada Lovelace',
  });

  await act(async () => {
    refresh();
  });

  expect(screen.getByRole('alert'))
    .toHaveTextContent('Refresh failed');

  expect(screen.queryByRole('article'))
    .not.toBeInTheDocument();

  await act(async () => {
    refresh();
  });

  expect(screen.getByRole('heading', {
    name: 'Ada Lovelace',
  })).toBeInTheDocument();

  expect(screen.queryByRole('alert'))
    .not.toBeInTheDocument();

  expect(fetchMock).toHaveBeenCalledTimes(3);
});

// PAGINATION AFTER REFRESH

test('returns to a valid page when the refreshed list becomes shorter', async () => {
  const { refresh } = mockHikeIntervals();

  const hikes = Array.from({ length: 3 }, (_, index) => ({
    id: index + 1,
    hiker: { firstName: `Hiker ${index + 1}` },
    destination: `Destination ${index + 1}`,
    expectedReturnTime: new Date(
      Date.now() + (index + 1) * 60 * 60 * 1000,
    ).toISOString(),
  }));

  vi.stubGlobal(
    'fetch',
    vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, hikes))
      .mockResolvedValueOnce(jsonResponse(200, [hikes[0]])),
  );

  render(<ActiveHikes />);

  await screen.findByRole('heading', { name: 'Hiker 1' });

  fireEvent.click(screen.getByRole('button', {
    name: 'Next page',
  }));

  expect(screen.getByRole('heading', {
    name: 'Hiker 3',
  })).toBeInTheDocument();

  await act(async () => {
    refresh();
  });

  expect(screen.getByRole('heading', {
    name: 'Hiker 1',
  })).toBeInTheDocument();

  expect(screen.getByText('1 hike'))
    .toBeInTheDocument();

  expect(screen.queryByRole('navigation', {
    name: 'Active hikes pages',
  })).not.toBeInTheDocument();
});

// COMPONENT CLEANUP

test.each(['success', 'failure'])(
  'clears intervals and handles pending %s after unmounting',
  async (outcome) => {
    const { clearIntervalMock } = mockHikeIntervals();

    let resolveRequest;
    let rejectRequest;

    const fetchMock = vi.fn(() => new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    }));

    vi.stubGlobal('fetch', fetchMock);

    const { unmount, container } = render(<ActiveHikes />);

    unmount();

    expect(clearIntervalMock)
      .toHaveBeenCalledWith(60_000);

    expect(clearIntervalMock)
      .toHaveBeenCalledWith(30_000);

    await act(async () => {
      if (outcome === 'success') {
        resolveRequest(await jsonResponse(200, []));
      } else {
        rejectRequest(new Error('Request failed after unmount'));
      }
    });

    expect(container).toBeEmptyDOMElement();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

// MH-156: planned hikes vs hikes on the trail vs overdue hikes

function hoursFromNow(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

const STATUS_HIKES = [
  {
    id: 1,
    hiker: { firstName: 'Paula', lastName: 'Planned' },
    destination: 'Colle del Nivolet',
    departureTime: hoursFromNow(3),
    expectedReturnTime: hoursFromNow(8),
  },
  {
    id: 2,
    hiker: { firstName: 'Tom', lastName: 'Trail' },
    destination: 'Lago Serrù',
    departureTime: hoursFromNow(-2),
    expectedReturnTime: hoursFromNow(2),
  },
  {
    id: 3,
    hiker: { firstName: 'Olga', lastName: 'Overdue' },
    destination: 'Punta Bianca',
    departureTime: hoursFromNow(-6),
    expectedReturnTime: hoursFromNow(-1.5),
  },
  {
    id: 4,
    hiker: { firstName: 'Piero', lastName: 'Soon' },
    destination: 'Rifugio Gastaldi',
    departureTime: hoursFromNow(1),
    expectedReturnTime: hoursFromNow(4),
  },
];

async function renderStatusHikes() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, STATUS_HIKES)));
  render(<ActiveHikes />);
  await screen.findByRole('heading', { name: 'Olga Overdue' });
}

function headings() {
  return screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
}

test('tells planned, on-the-trail and overdue hikes apart with badges and colors', async () => {
  await renderStatusHikes();

  const overdue = screen.getByRole('article', { name: 'Olga Overdue: Overdue' });
  expect(overdue).toHaveClass('active-hike-card--overdue');
  expect(within(overdue).getByText('Overdue', { selector: '.active-hike-status' }))
    .toHaveClass('active-hike-status--overdue');
  expect(within(overdue).getByText('Overdue by 1h 30m')).toBeInTheDocument();
  expect(within(overdue).getByText('Expected return')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  const planned = screen.getByRole('article', { name: 'Piero Soon: Planned' });
  expect(planned).toHaveClass('active-hike-card--planned');
  expect(within(planned).getByText('Planned', { selector: '.active-hike-status' }))
    .toHaveClass('active-hike-status--planned');
  expect(within(planned).getByText('Planned departure')).toBeInTheDocument();
  expect(within(planned).queryByText(/Overdue by/)).not.toBeInTheDocument();
});

test('shows overdue hikes first, then the ones on the trail, then planned ones by departure', async () => {
  await renderStatusHikes();

  expect(headings()).toEqual(['Olga Overdue', 'Tom Trail']);
  expect(screen.getByRole('article', { name: 'Tom Trail: On the trail' }))
    .toHaveClass('active-hike-card--on-trail');

  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(headings()).toEqual(['Piero Soon', 'Paula Planned']);
});

test('filters planned hikes separately from the ones already started', async () => {
  await renderStatusHikes();

  expect(screen.getByRole('button', { name: 'Planned (2)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'On the trail (1)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Overdue (1)' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Planned (2)' }));
  expect(headings()).toEqual(['Piero Soon', 'Paula Planned']);
  expect(screen.getByText('2 hikes')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'On the trail (1)' }));
  expect(headings()).toEqual(['Tom Trail']);
});

test('shows a specific empty state when there are no planned hikes', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [STATUS_HIKES[1]])));
  render(<ActiveHikes />);
  await screen.findByRole('heading', { name: 'Tom Trail' });

  fireEvent.click(screen.getByRole('button', { name: 'Planned' }));

  expect(screen.getByRole('status')).toHaveTextContent('No planned hikes right now.');
});

test('moves a planned hike to the trail once its departure time has passed', async () => {
  const initialTime = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(initialTime);
  const { updateClock } = mockHikeIntervals();
  const hike = {
    id: 1,
    hiker: { firstName: 'Paula', lastName: 'Planned' },
    destination: 'Colle del Nivolet',
    departureTime: new Date(initialTime + 10 * 60 * 1000).toISOString(),
    expectedReturnTime: new Date(initialTime + 5 * 60 * 60 * 1000).toISOString(),
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [hike])));
  render(<ActiveHikes />);

  expect(await screen.findByRole('article', { name: 'Paula Planned: Planned' })).toBeInTheDocument();

  clock.mockReturnValue(initialTime + 11 * 60 * 1000);
  await act(async () => {
    updateClock();
  });

  expect(screen.getByRole('article', { name: 'Paula Planned: On the trail' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'On the trail (1)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Planned' })).toBeInTheDocument();
});

// MH-23: staff can see who is taking part in each hike
test('shows the party of each active hike', async () => {
  const withParty = {
    id: 1,
    hiker: { firstName: 'Ada', lastName: 'Lovelace' },
    destination: 'Rifugio Gastaldi',
    departureTime: '2000-07-14T06:00:00.000Z',
    expectedReturnTime: '2099-07-14T18:00:00.000Z',
    partySize: 4,
    partyMembers: [
      { id: 1, firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' },
      { id: 2, firstName: 'Marco', lastName: 'Bianchi', phone: null },
    ],
  };
  const withoutParty = {
    ...withParty,
    id: 2,
    hiker: { firstName: 'Grace', lastName: 'Hopper' },
    partySize: null,
    partyMembers: [],
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [withParty, withoutParty])));
  render(<ActiveHikes />);

  const adaCard = (await screen.findByRole('heading', { name: 'Ada Lovelace' })).closest('article');
  expect(within(adaCard).getByRole('heading', { name: 'Party' })).toBeInTheDocument();
  expect(adaCard).toHaveTextContent('4 people (including the registering hiker)');
  expect(within(adaCard).getByRole('link', { name: '+39 333 1234567' }))
    .toHaveAttribute('href', 'tel:+39 333 1234567');
  expect(adaCard).toHaveTextContent('Marco Bianchi');
  expect(adaCard).toHaveTextContent('1 person not named');

  const graceCard = screen.getByRole('heading', { name: 'Grace Hopper' }).closest('article');
  expect(within(graceCard).getByText('Not specified')).toBeInTheDocument();
});

// MH-25: emergency details reachable from Active hikes, warden only.

const overdueHike = () => ({
  id: 7,
  hiker: { firstName: 'Ada', lastName: 'Lovelace' },
  destination: 'Rifugio Gastaldi',
  departureTime: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
  expectedReturnTime: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
});

test('does not offer emergency details to employees', async () => {
  auth.user = { id: 2, role: 'EMPLOYEE' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [overdueHike()])));

  render(<ActiveHikes />);

  await screen.findByRole('heading', { name: 'Ada Lovelace' });
  expect(
    screen.queryByRole('button', { name: /emergency details/i }),
  ).not.toBeInTheDocument();
});

test('lets the warden open the emergency details of a hike', async () => {
  auth.user = { id: 3, role: 'WARDEN' };
  const details = {
    hikeId: 7,
    status: 'ONGOING',
    destination: 'Rifugio Gastaldi',
    route: 'Via the Chiaretto lake',
    waypoints: [],
    departureTime: overdueHike().departureTime,
    expectedReturnTime: overdueHike().expectedReturnTime,
    isOverdue: true,
    overdueMinutes: 180,
    generatedAt: new Date().toISOString(),
    hiker: { id: 1, firstName: 'Ada', lastName: 'Lovelace', phone: '+39 333 1234567' },
    party: { partySize: null, members: [] },
    alerts: [],
  };
  const fetchMock = vi.fn((url) =>
    url === '/api/hikes/7/emergency'
      ? jsonResponse(200, details)
      : jsonResponse(200, [overdueHike()]),
  );
  vi.stubGlobal('fetch', fetchMock);

  render(<ActiveHikes />);

  const button = await screen.findByRole('button', { name: /emergency details/i });
  expect(button).toHaveClass('active-hike-emergency-button--urgent');
  fireEvent.click(button);

  const dialog = await screen.findByRole('dialog', {
    name: 'Emergency details: Ada Lovelace',
  });
  expect(await within(dialog).findByText('Overdue by 3h')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/hikes/7/emergency',
    expect.objectContaining({ credentials: 'include' }),
  );

  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
