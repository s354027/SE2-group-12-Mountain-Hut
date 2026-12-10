import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MyHikes from '../src/pages/hiker/MyHikes.jsx';


function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

function renderPage(props = {}) {
  return render(
    <MemoryRouter>
      <MyHikes {...props} />
    </MemoryRouter>,
  );
}

// Already departed (MH-156: only started hikes can be confirmed as returned).
const ongoingHike = {
  id: 1,
  destination: 'Rifugio Quintino Sella',
  route: 'via the Chiaretto lake',
  waypoints: ['Lago Grande di Viso', 'Viso Mozzo'],
  departureTime: '2000-07-14T06:00:00.000Z',
  expectedReturnTime: '2099-07-14T18:00:00.000Z',
  status: 'ONGOING',
};

const returnedHike = {
  id: 2,
  destination: 'Rifugio Gastaldi',
  route: null,
  waypoints: [],
  departureTime: '2099-07-10T06:00:00.000Z',
  expectedReturnTime: '2099-07-10T15:00:00.000Z',
  status: 'RETURNED',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('My hikes (MH-20 registered hikes)', () => {
  test('loads the hiker\'s registered hikes and shows their details', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, [ongoingHike, returnedHike]));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderPage();

    expect(screen.getByRole('status')).toHaveTextContent('Loading your hikes...');

    const ongoingCard = (await screen.findByRole('heading', { name: 'Rifugio Quintino Sella' }))
      .closest('article');
    expect(ongoingCard).toHaveTextContent('Ongoing');
    expect(ongoingCard).toHaveTextContent('via the Chiaretto lake');
    expect(ongoingCard).toHaveTextContent('Lago Grande di Viso');
    expect(ongoingCard).toHaveTextContent('Viso Mozzo');

    const returnedCard = screen.getByRole('heading', { name: 'Rifugio Gastaldi' }).closest('article');
    expect(returnedCard).toHaveTextContent('Returned');
    expect(returnedCard).not.toHaveTextContent('Planned route');
    expect(returnedCard).not.toHaveTextContent('Waypoints');

    expect(container.querySelector('time[datetime="2000-07-14T06:00:00.000Z"]')).toBeInTheDocument();
    expect(container.querySelector('time[datetime="2099-07-14T18:00:00.000Z"]')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/hikes/mine',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
  });

  test('shows an empty state when no hike has been registered', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [])));
    renderPage();

    expect(await screen.findByRole('heading', { name: 'No hikes registered yet.' })).toBeInTheDocument();
  });

  test('shows the API error when the hikes cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      jsonResponse(500, { error: 'Failed to retrieve hikes' }),
    ));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to retrieve hikes');
  });

  test('shows an error when the response is not a list of hikes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { id: 1 })));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Unexpected response while loading hikes.');
  });

  test('links to the hike registration form', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [])));
    renderPage();

    expect(screen.getByRole('link', { name: /Register a hike/ })).toHaveAttribute('href', '/hikes/new');
    await screen.findByRole('heading', { name: 'No hikes registered yet.' });
  });

  test('hides the registration link when registration is not available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [])));
    renderPage({ registrationAvailable: false });

    await screen.findByRole('heading', { name: 'No hikes registered yet.' });
    expect(screen.queryByRole('link', { name: /Register a hike/ })).not.toBeInTheDocument();
  });
});

// SAFE ARRIVAL UPDATE

test('updates only the selected hike after confirming safe arrival', async () => {
  const updatedHike = {
    ...ongoingHike,
    status: 'RETURNED',
  };

  const fetchMock = vi.fn()
    .mockResolvedValueOnce(
      jsonResponse(200, [ongoingHike, returnedHike]),
    )
    .mockResolvedValueOnce(
      jsonResponse(200, updatedHike),
    );

  vi.stubGlobal('fetch', fetchMock);

  renderPage();

  const ongoingCard = await screen.findByRole('article', {
    name: ongoingHike.destination,
  });

  const returnedCard = screen.getByRole('article', {
    name: returnedHike.destination,
  });

  const dialog = ongoingCard.querySelector('dialog');

  // Provide native dialog methods for jsdom.
  dialog.showModal = vi.fn(function () {
    this.setAttribute('open', '');
  });

  dialog.close = vi.fn(function () {
    this.removeAttribute('open');
  });

  fireEvent.click(within(ongoingCard).getByRole('button', {
    name: 'Confirm safe arrival',
  }));

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Confirm arrival',
  }));

  expect(await within(ongoingCard).findByText('Returned'))
    .toBeInTheDocument();

  expect(within(ongoingCard).queryByRole('button', {
    name: 'Confirm safe arrival',
  })).not.toBeInTheDocument();

  expect(within(returnedCard).getByText('Returned'))
    .toBeInTheDocument();

  expect(screen.getAllByRole('article')).toHaveLength(2);

  expect(ongoingCard)
    .toHaveTextContent(ongoingHike.route);

  expect(fetchMock).toHaveBeenNthCalledWith(
    2,
    `/api/hikes/${ongoingHike.id}/close`,
    {
      method: 'PATCH',
      headers: undefined,
      credentials: 'include',
      body: undefined,
    },
  );

  // Updating the hike must not require another GET request.
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

// MISSING AND INVALID INFORMATION

test.each([
  [null, 'invalid-date', null],
  ['', undefined, 'invalid-waypoints'],
  ['invalid-date', '', {}],
])(
  'handles missing and invalid hike information (%j, %j, %j)',
  async (departureTime, expectedReturnTime, waypoints) => {
    const hike = {
      ...returnedHike,
      departureTime,
      expectedReturnTime,
      waypoints,
      route: null,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, [hike])),
    );

    renderPage();

    const card = await screen.findByRole('article', {
      name: hike.destination,
    });

    expect(within(card).getAllByText('Not available'))
      .toHaveLength(2);

    expect(within(card).queryByRole('heading', {
      name: 'Waypoints',
    })).not.toBeInTheDocument();

    expect(within(card).queryByRole('heading', {
      name: 'Planned route',
    })).not.toBeInTheDocument();
  },
);

// UNEXPECTED STATUS

test('displays an unknown hike status without arrival actions', async () => {
  const hike = {
    ...ongoingHike,
    status: 'UNKNOWN',
  };

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(jsonResponse(200, [hike])),
  );

  renderPage();

  const card = await screen.findByRole('article', {
    name: hike.destination,
  });

  expect(within(card).getByText('UNKNOWN'))
    .toBeInTheDocument();

  expect(within(card).queryByRole('button', {
    name: 'Confirm safe arrival',
  })).not.toBeInTheDocument();
});

// FALLBACK ERROR

test('displays a fallback error when the request has no message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue({}),
  );

  renderPage();

  expect(await screen.findByRole('alert'))
    .toHaveTextContent('Could not load your hikes.');

  expect(screen.queryByRole('status'))
    .not.toBeInTheDocument();

  expect(screen.queryByRole('article'))
    .not.toBeInTheDocument();
});

// COMPONENT CLEANUP

test.each(['success', 'failure'])(
  'handles a pending request ending in %s after unmounting',
  async (outcome) => {
    let resolveRequest;
    let rejectRequest;

    const fetchMock = vi.fn(() => new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    }));

    vi.stubGlobal('fetch', fetchMock);

    const { unmount, container } = renderPage();

    expect(screen.getByRole('status'))
      .toHaveTextContent('Loading your hikes...');

    unmount();

    await act(async () => {
      if (outcome === 'success') {
        resolveRequest(await jsonResponse(200, [ongoingHike]));
      } else {
        rejectRequest(new Error('Request failed after unmount'));
      }
    });

    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);

// MH-156: planned / ongoing / cancelled hikes, and cancelling a planned hike

const plannedHike = {
  ...ongoingHike,
  id: 5,
  destination: 'Punta Gnifetti',
  departureTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  expectedReturnTime: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
};

const startedHike = {
  ...ongoingHike,
  id: 3,
  destination: 'Lago Chiaretto',
  departureTime: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  expectedReturnTime: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
};

const cancelledHike = { ...plannedHike, id: 4, destination: 'Colle del Nivolet', status: 'CANCELLED' };

function mockDialogs(card) {
  for (const dialog of card.querySelectorAll('dialog')) {
    dialog.showModal = vi.fn(function () { this.setAttribute('open', ''); });
    dialog.close = vi.fn(function () { this.removeAttribute('open'); });
  }
}

describe('My hikes (MH-156 hike status and cancellation)', () => {
  test('shows Planned, Ongoing and Cancelled badges', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [plannedHike, startedHike, cancelledHike])));
    renderPage();

    const planned = await screen.findByRole('article', { name: plannedHike.destination });
    expect(within(planned).getByText('Planned')).toHaveClass('my-hike-status--planned');

    const started = screen.getByRole('article', { name: startedHike.destination });
    expect(within(started).getByText('Ongoing')).toHaveClass('my-hike-status--ongoing');

    const cancelled = screen.getByRole('article', { name: cancelledHike.destination });
    expect(within(cancelled).getByText('Cancelled')).toHaveClass('my-hike-status--cancelled');
    expect(within(cancelled).queryByRole('button')).not.toBeInTheDocument();
  });

  test('offers cancellation before departure and safe arrival only after it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [plannedHike, startedHike])));
    renderPage();

    const planned = await screen.findByRole('article', { name: plannedHike.destination });
    expect(within(planned).getByRole('button', { name: 'Cancel hike' })).toBeInTheDocument();
    expect(within(planned).queryByRole('button', { name: 'Confirm safe arrival' })).not.toBeInTheDocument();

    const started = screen.getByRole('article', { name: startedHike.destination });
    expect(within(started).queryByRole('button', { name: 'Cancel hike' })).not.toBeInTheDocument();
    expect(within(started).getByRole('button', { name: 'Confirm safe arrival' })).toBeInTheDocument();
  });

  test('cancels a planned hike and updates only its card', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, [plannedHike, startedHike]))
      .mockResolvedValueOnce(jsonResponse(200, { ...plannedHike, status: 'CANCELLED' }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    const planned = await screen.findByRole('article', { name: plannedHike.destination });
    mockDialogs(planned);
    fireEvent.click(within(planned).getByRole('button', { name: 'Cancel hike' }));

    const dialog = planned.querySelector('dialog.hike-cancel-dialog');
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent('Cancel this hike?');

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel hike' }));
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/hikes/${plannedHike.id}/cancel`,
      expect.objectContaining({ method: 'PATCH' }),
    );
    const updated = screen.getByRole('article', { name: plannedHike.destination });
    expect(within(updated).getByText('Cancelled')).toBeInTheDocument();
    expect(within(updated).queryByRole('button')).not.toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: startedHike.destination })).getByText('Ongoing'))
      .toBeInTheDocument();
  });
});

// MH-23: party shown on the cards and editable until the hike starts
describe('My hikes (MH-23 party)', () => {
  const partyHike = {
    ...plannedHike,
    id: 5,
    destination: 'Rifugio Vittorio Sella',
    partySize: 3,
    partyMembers: [{ id: 1, firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' }],
  };

  test('shows the party of each hike', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [partyHike, startedHike])));
    renderPage();

    const card = await screen.findByRole('article', { name: partyHike.destination });
    expect(within(card).getByRole('heading', { name: 'Party' })).toBeInTheDocument();
    expect(card).toHaveTextContent('3 people (including the registering hiker)');
    expect(card).toHaveTextContent('Anna Rossi · +39 333 1234567');
    expect(card).toHaveTextContent('1 person not named');

    const started = screen.getByRole('article', { name: startedHike.destination });
    expect(started).toHaveTextContent('Not specified');
  });

  test('lets the hiker edit the party only before departure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [partyHike, startedHike, cancelledHike])));
    renderPage();

    const planned = await screen.findByRole('article', { name: partyHike.destination });
    expect(within(planned).getByRole('button', { name: 'Edit party' })).toBeInTheDocument();

    const started = screen.getByRole('article', { name: startedHike.destination });
    expect(within(started).queryByRole('button', { name: /party/i })).not.toBeInTheDocument();

    const cancelled = screen.getByRole('article', { name: cancelledHike.destination });
    expect(within(cancelled).queryByRole('button', { name: /party/i })).not.toBeInTheDocument();
  });

  test('updates the card after saving the party', async () => {
    const updated = {
      ...partyHike,
      partySize: 2,
      partyMembers: [{ id: 9, firstName: 'Marco', lastName: 'Bianchi', phone: null }],
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, [partyHike]))
      .mockResolvedValueOnce(jsonResponse(200, updated));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    const card = await screen.findByRole('article', { name: partyHike.destination });
    mockDialogs(card);
    fireEvent.click(within(card).getByRole('button', { name: 'Edit party' }));
    const dialog = card.querySelector('dialog.hike-party-dialog');

    fireEvent.change(within(dialog).getByLabelText('Party size (including you)'), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('Party member 1 first name'), { target: { value: 'Marco' } });
    fireEvent.change(within(dialog).getByLabelText('Party member 1 last name'), { target: { value: 'Bianchi' } });
    fireEvent.change(within(dialog).getByLabelText('Party member 1 phone'), { target: { value: '' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save party' }));
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/hikes/${partyHike.id}/party`,
      expect.objectContaining({ method: 'PUT' }),
    );
    const refreshed = screen.getByRole('article', { name: partyHike.destination });
    expect(refreshed).toHaveTextContent('2 people (including the registering hiker)');
    expect(refreshed).toHaveTextContent('Marco Bianchi');
    expect(refreshed).not.toHaveTextContent('Anna Rossi');
  });

  test('keeps the party visible after cancelling the hike', async () => {
    // The cancel response does not include the party members.
    const { partyMembers: _omitted, ...cancelResponse } = { ...partyHike, status: 'CANCELLED' };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, [partyHike]))
      .mockResolvedValueOnce(jsonResponse(200, cancelResponse)));
    renderPage();

    const card = await screen.findByRole('article', { name: partyHike.destination });
    mockDialogs(card);
    fireEvent.click(within(card).getByRole('button', { name: 'Cancel hike' }));
    const dialog = card.querySelector('dialog.hike-cancel-dialog');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel hike' }));
    });

    const updated = screen.getByRole('article', { name: partyHike.destination });
    expect(within(updated).getByText('Cancelled')).toBeInTheDocument();
    expect(updated).toHaveTextContent('Anna Rossi');
  });
});
