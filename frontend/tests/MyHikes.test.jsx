import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

const ongoingHike = {
  id: 1,
  destination: 'Rifugio Quintino Sella',
  route: 'via the Chiaretto lake',
  waypoints: ['Lago Grande di Viso', 'Viso Mozzo'],
  departureTime: '2099-07-14T06:00:00.000Z',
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

    expect(container.querySelector('time[datetime="2099-07-14T06:00:00.000Z"]')).toBeInTheDocument();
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
