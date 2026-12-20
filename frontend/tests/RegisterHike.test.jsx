import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import RegisterHike from '../src/pages/hiker/RegisterHike.jsx';

const DEPARTURE = '2099-07-14T08:00';
const RETURN = '2099-07-14T17:30';

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/hikes/new']}>
      <Routes>
        <Route path="/hikes/new" element={<RegisterHike />} />
        <Route path="/hikes" element={<h1>My hikes stub</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

function field(label) {
  return screen.getByLabelText(label);
}

function type(label, value) {
  fireEvent.change(field(label), { target: { value } });
}

function fillForm({
  destination = 'Rifugio Quintino Sella',
  route = '',
  waypoints = '',
  departure = DEPARTURE,
  expectedReturn = RETURN,
} = {}) {
  type('Destination *', destination);
  type('Route', route);
  type('Intermediate passage points', waypoints);
  type('Planned departure *', departure);
  type('Expected return *', expectedReturn);
}

function submitForm() {
  fireEvent.submit(screen.getByRole('button', { name: 'Register hike' }).closest('form'));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('predefined hikes', () => {
  test('fills destination, route and waypoints from a predefined hike', () => {
    renderPage();

    fireEvent.change(field('Choose a predefined hike'), { target: { value: 'quintino-sella' } });

    expect(field('Destination *')).toHaveValue('Rifugio Quintino Sella');
    expect(field('Route')).toHaveValue('via the Chiaretto lake');
    expect(field('Intermediate passage points')).toHaveValue('Viso Mozzo');
  });

  test('clears the hike information when the empty option is chosen again', () => {
    renderPage();
    const select = field('Choose a predefined hike');

    fireEvent.change(select, { target: { value: 'gastaldi' } });
    fireEvent.change(select, { target: { value: '' } });

    expect(field('Destination *')).toHaveValue('');
    expect(field('Route')).toHaveValue('');
    expect(field('Intermediate passage points')).toHaveValue('');
  });

  test.each(['Destination *', 'Route', 'Intermediate passage points'])(
    'resets the predefined selection when %s is edited by hand',
    (label) => {
      renderPage();
      const select = field('Choose a predefined hike');
      fireEvent.change(select, { target: { value: 'gastaldi' } });

      type(label, 'Custom value');

      expect(select).toHaveValue('');
      expect(field(label)).toHaveValue('Custom value');
    },
  );
});

describe('client-side validation', () => {
  test.each([
    ['a blank destination', { destination: '   ' }, 'Destination is required.'],
    ['a missing departure', { departure: '' }, 'Enter valid departure and expected return date and time.'],
    ['a missing expected return', { expectedReturn: '' }, 'Enter valid departure and expected return date and time.'],
    ['a departure in the past', { departure: '2000-01-01T08:00' }, 'Departure must be in the future.'],
    ['a return equal to the departure', { expectedReturn: DEPARTURE }, 'Expected return must be after departure.'],
    ['a return before the departure', { expectedReturn: '2099-07-14T07:00' }, 'Expected return must be after departure.'],
  ])('rejects %s without calling the API', (_label, values, message) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm(values);
    submitForm();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('constrains the expected return to come after the chosen departure', () => {
    renderPage();

    expect(field('Planned departure *')).toHaveAttribute('min');
    type('Planned departure *', DEPARTURE);

    expect(field('Expected return *')).toHaveAttribute('min', DEPARTURE);
  });
});

describe('submission', () => {
  test('sends the normalized hike to the API and returns to My hikes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { id: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm({
      destination: '  Rifugio Quintino Sella  ',
      route: '   ',
      waypoints: ' Lago Grande di Viso \n\n  Viso Mozzo  \n',
    });
    submitForm();

    expect(await screen.findByRole('heading', { name: 'My hikes stub' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/hikes');
    expect(options).toEqual(expect.objectContaining({ method: 'POST', credentials: 'include' }));
    expect(JSON.parse(options.body)).toEqual({
      destination: 'Rifugio Quintino Sella',
      route: null,
      waypoints: ['Lago Grande di Viso', 'Viso Mozzo'],
      departureTime: new Date(DEPARTURE).toISOString(),
      expectedReturnTime: new Date(RETURN).toISOString(),
    });
  });

  test('submits a predefined hike as selected', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { id: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fireEvent.change(field('Choose a predefined hike'), { target: { value: 'quintino-sella' } });
    type('Planned departure *', DEPARTURE);
    type('Expected return *', RETURN);
    submitForm();

    await screen.findByRole('heading', { name: 'My hikes stub' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(
      expect.objectContaining({
        destination: 'Rifugio Quintino Sella',
        route: 'via the Chiaretto lake',
        waypoints: ['Viso Mozzo'],
      }),
    );
  });

  test('disables the form actions while the hike is being registered', async () => {
    let resolveRequest;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { resolveRequest = resolve; })));
    renderPage();

    fillForm();
    submitForm();

    expect(await screen.findByRole('button', { name: 'Registering...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();

    resolveRequest(await jsonResponse(201, { id: 1 }));
    expect(await screen.findByRole('heading', { name: 'My hikes stub' })).toBeInTheDocument();
  });

  test('shows the server error for an overlapping hike and stays on the form', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      jsonResponse(409, { error: 'You already have a hike scheduled during this time' }),
    ));
    renderPage();

    fillForm();
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a hike scheduled during this time',
    );
    expect(screen.getByRole('heading', { name: 'Hike Registration' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register hike' })).toBeEnabled());
  });

  test('goes back to My hikes when the registration is cancelled', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('heading', { name: 'My hikes stub' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

test('returns to the previous page using the My Hikes button', async () => {
  const fetchMock = vi.fn();

  vi.stubGlobal('fetch', fetchMock);

  render(
    <MemoryRouter
      initialEntries={['/hikes', '/hikes/new']}
      initialIndex={1}
    >
      <Routes>
        <Route
          path="/hikes/new"
          element={<RegisterHike />}
        />
        <Route
          path="/hikes"
          element={<h1>My hikes stub</h1>}
        />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole('button', {
    name: 'My Hikes',
  }));

  expect(await screen.findByRole('heading', {
    name: 'My hikes stub',
  })).toBeInTheDocument();

  expect(fetchMock).not.toHaveBeenCalled();
});
// MH-23: optional party size and partial list of known party members
describe('party members', () => {
  function setPartySize(value) {
    type('Party size (including you)', value);
  }

  function addMember(number, { firstName = '', lastName = '', phone = '' }) {
    fireEvent.click(screen.getByRole('button', { name: 'Add party member' }));
    type(`Party member ${number} first name`, firstName);
    type(`Party member ${number} last name`, lastName);
    type(`Party member ${number} phone`, phone);
  }

  test('sends the party size and the known members with the hike', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { id: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm();
    setPartySize('4');
    addMember(1, { firstName: ' Anna ', lastName: 'Rossi', phone: '+39 333 1234567' });
    addMember(2, { firstName: 'Marco', lastName: 'Bianchi' });
    submitForm();

    await screen.findByRole('heading', { name: 'My hikes stub' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(
      expect.objectContaining({
        partySize: 4,
        members: [
          { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' },
          { firstName: 'Marco', lastName: 'Bianchi', phone: null },
        ],
      }),
    );
  });

  test('sends only the party size when no member is known', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { id: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm();
    setPartySize('3');
    submitForm();

    await screen.findByRole('heading', { name: 'My hikes stub' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.partySize).toBe(3);
    expect(body.members).toEqual([]);
  });

  test('does not send any party information when the party size is empty', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { id: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm();
    submitForm();

    await screen.findByRole('heading', { name: 'My hikes stub' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('partySize');
    expect(body).not.toHaveProperty('members');
  });

  test.each([
    ['an invalid party size', () => setPartySize('0'), 'Party size must be a whole number between 1 and 50.'],
    [
      'a member without a last name',
      () => {
        setPartySize('3');
        addMember(1, { firstName: 'Anna' });
      },
      'Enter first and last name for every party member.',
    ],
    [
      'members left after reducing the party size',
      () => {
        setPartySize('3');
        addMember(1, { firstName: 'Anna', lastName: 'Rossi' });
        addMember(2, { firstName: 'Marco', lastName: 'Bianchi' });
        setPartySize('2');
      },
      'A party of 2 can list at most 1 other person (the party size includes you).',
    ],
  ])('shows an error and does not submit with %s', async (_label, fillParty, message) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    fillForm();
    fillParty();
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
