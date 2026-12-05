import { afterEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ActiveHikes from '../src/pages/staff/ActiveHikes.jsx';

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

afterEach(() => {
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
    screen.getByRole('group', { name: 'Filter hikes by return status' }),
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

  fireEvent.click(screen.getByRole('button', { name: 'On track (1)' }));

  expect(screen.getByRole('heading', { name: 'Alex Track' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Blair Soon' })).not.toBeInTheDocument();
  expect(screen.getByText('1 hike')).toBeInTheDocument();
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

    // Hikes with unknown return status are not on track.
    fireEvent.click(screen.getByRole('button', {
      name: 'On track (1)',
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

test('shows an empty state when no hikes are on track', async () => {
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
    name: 'On track',
  }));

  expect(screen.getByRole('status'))
    .toHaveTextContent('No hikes are currently on track.');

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

  expect(screen.getByRole('button', {
    name: 'On track (1)',
  })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', {
    name: 'On track (1)',
  }));

  // Advance into the "due soon" interval.
  clock.mockReturnValue(initialTime + 20 * 60 * 1000);

  await act(async () => {
    updateClock();
  });

  expect(screen.getByRole('status'))
    .toHaveTextContent('No hikes are currently on track.');

  expect(screen.getByRole('button', {
    name: 'On track',
  })).toBeInTheDocument();

  // Advance beyond the expected return time.
  clock.mockReturnValue(initialTime + 41 * 60 * 1000);

  await act(async () => {
    updateClock();
  });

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