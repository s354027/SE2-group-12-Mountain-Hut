import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import MenusManager from '../src/pages/staff/MenusManager.jsx';
import {
  formatTimeRange,
  hasStarted,
  shortTime,
  mealLabel,
  mealIcon,
  readableDate,
  readableDateKey,
} from '../src/pages/staff/menuSlots.js';
import MenuSlotModal from '../src/pages/staff/MenuSlotModal.jsx';

// Wednesday 10 July 2030, 10:00 local time: both slots are in the same week.
const NOW = new Date(2030, 6, 10, 10, 0, 0);

const FUTURE_SLOT = {
  id: 1, date: '2030-07-10', startTime: '12:00:00', duration: 60,
  meal: 'LUNCH', status: 'OPEN', totalCapacity: 8, tables: [],
};
const PAST_SLOT = {
  id: 2, date: '2030-07-09', startTime: '19:00:00', duration: 90,
  meal: 'DINNER', status: 'OPEN', totalCapacity: 8, tables: [],
};

const FUTURE_MENU = { id: 11, slotId: 1, description: 'Polenta and stew', price: '18.50' };
const PAST_MENU = { id: 12, slotId: 2, description: 'Old **dinner** menu', price: null };
const HISTORY = [
  { ...PAST_MENU, slot: { id: 2, date: '2030-07-09', startTime: '19:00:00', meal: 'DINNER' } },
  { id: 13, slotId: 3, description: 'Gnocchi with butter', price: '12.00', slot: { id: 3, date: '2030-07-01', startTime: '12:00:00', meal: 'LUNCH' } },
];

const FUTURE_BUTTON = /Manage menu 2030-07-10 12:00 LUNCH/;
const PAST_BUTTON = /Manage menu 2030-07-09 19:00 DINNER/;

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

// overrides: { 'METHOD url': (options) => response }
function stubFetch(overrides = {}) {
  const fetchMock = vi.fn((url, options = {}) => {
    const method = options.method || 'GET';
    const key = `${method} ${url}`;
    if (overrides[key]) return overrides[key](options);
    if (key === 'GET /api/slots') return jsonResponse(200, [FUTURE_SLOT, PAST_SLOT]);
    if (key === 'GET /api/menus?slotId=1') return jsonResponse(200, [FUTURE_MENU]);
    if (key === 'GET /api/menus?slotId=2') return jsonResponse(200, [PAST_MENU]);
    if (key === 'GET /api/menus/history') return jsonResponse(200, HISTORY);
    return jsonResponse(404, { error: `Unexpected ${key}` });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

// The menu editor is an editable area: typing is simulated by setting its HTML.
function menuEditor(dialog) {
  return within(dialog).getByRole('textbox', { name: 'Menu' });
}

function typeMenu(dialog, html) {
  const editor = menuEditor(dialog);
  editor.innerHTML = html;
  fireEvent.input(editor);
}

function callsTo(fetchMock, method, url) {
  return fetchMock.mock.calls.filter(([u, o = {}]) => u === url && (o.method || 'GET') === method);
}

// Opens the slot dialog and waits until its menus are loaded.
async function openSlot(name, menuText) {
  render(<MenusManager />);
  fireEvent.click(await screen.findByRole('button', { name }));
  const dialog = screen.getByRole('dialog');
  await within(dialog).findByText(menuText);
  return dialog;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('slot helpers follow the slot start time', () => {
  expect(hasStarted(FUTURE_SLOT)).toBe(false);
  expect(hasStarted(PAST_SLOT)).toBe(true);
  expect(formatTimeRange('19:00:00', 90)).toBe('19:00 – 20:30');
});

test('lists the week slots and opens the selected slot in a dialog', async () => {
  stubFetch();
  render(<MenusManager />);

  expect(await screen.findByRole('button', { name: FUTURE_BUTTON })).toHaveTextContent('Manage menu');
  expect(screen.getByRole('button', { name: PAST_BUTTON })).toHaveTextContent('View menu');
  expect(screen.getByText('Past')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: FUTURE_BUTTON }));
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByText('Polenta and stew')).toBeInTheDocument();
  expect(within(dialog).getByText('€18.50')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Add menu' })).toBeInTheDocument();
});

test('closes the dialog with the close button and with Escape', async () => {
  stubFetch();
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(document.body).not.toHaveClass('modal-open');

  fireEvent.click(screen.getByRole('button', { name: FUTURE_BUTTON }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(document.body).toHaveClass('modal-open');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('creates a menu with the agreed request body', async () => {
  const fetchMock = stubFetch({
    'POST /api/menus': () => jsonResponse(201, { id: 20 }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  typeMenu(dialog, '<ul><li><b>Soup</b><ul><li>vegan</li></ul></li></ul>');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add menu' }));

  await within(dialog).findByText('Menu saved.');
  const [[, options]] = callsTo(fetchMock, 'POST', '/api/menus');
  expect(JSON.parse(options.body)).toEqual({ slotId: 1, description: '- **Soup**\n  - vegan', price: null });
  expect(callsTo(fetchMock, 'GET', '/api/menus?slotId=1')).toHaveLength(2);
});

test('does not send an empty menu', async () => {
  const fetchMock = stubFetch();
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  typeMenu(dialog, '&nbsp; ');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add menu' }));

  expect(await within(dialog).findByText('Menu description is required.')).toBeInTheDocument();
  expect(callsTo(fetchMock, 'POST', '/api/menus')).toHaveLength(0);
});

test('rejects a negative price', async () => {
  const fetchMock = stubFetch();
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  typeMenu(dialog, 'Soup');
  fireEvent.change(within(dialog).getByLabelText('Price (€, optional)'), { target: { value: '-2' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add menu' }));

  expect(await within(dialog).findByText(/Price must be a number/)).toBeInTheDocument();
  expect(callsTo(fetchMock, 'POST', '/api/menus')).toHaveLength(0);
});

test('edits an existing menu', async () => {
  const fetchMock = stubFetch({
    'PUT /api/menus/11': () => jsonResponse(200, { ...FUTURE_MENU, description: 'Polenta' }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' }));
  expect(menuEditor(dialog)).toHaveTextContent('Polenta and stew');
  expect(within(dialog).getByLabelText('Price (€, optional)')).toHaveValue(18.5);

  typeMenu(dialog, 'Polenta');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await within(dialog).findByText('Menu saved.');
  const [[, options]] = callsTo(fetchMock, 'PUT', '/api/menus/11');
  expect(JSON.parse(options.body)).toEqual({ description: 'Polenta', price: 18.5 });
});

test('deletes a menu after the in-app confirmation', async () => {
  const confirmSpy = vi.spyOn(window, 'confirm');
  const fetchMock = stubFetch({
    'DELETE /api/menus/11': () => Promise.resolve({ ok: true, status: 204, json: async () => null }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  const confirm = screen.getByRole('alertdialog', { name: 'Delete this menu?' });
  expect(callsTo(fetchMock, 'DELETE', '/api/menus/11')).toHaveLength(0);

  fireEvent.click(within(confirm).getByRole('button', { name: 'Delete menu' }));

  await within(dialog).findByText('Menu deleted.');
  expect(callsTo(fetchMock, 'DELETE', '/api/menus/11')).toHaveLength(1);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(confirmSpy).not.toHaveBeenCalled();
});

test('keeps the menu when the confirmation is cancelled', async () => {
  const fetchMock = stubFetch();
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Keep menu' }));

  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(callsTo(fetchMock, 'DELETE', '/api/menus/11')).toHaveLength(0);
});

test('Escape closes only the confirmation, not the slot dialog', async () => {
  stubFetch();
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  fireEvent.keyDown(window, { key: 'Escape' });

  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

test('shows the backend error inside the confirmation', async () => {
  stubFetch({
    'DELETE /api/menus/11': () => jsonResponse(409, { error: 'Slot has already started' }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete menu' }));

  const confirm = screen.getByRole('alertdialog');
  expect(await within(confirm).findByText('Slot has already started')).toBeInTheDocument();
});

test('reuses a previous menu by copying its text and price into the form', async () => {
  const fetchMock = stubFetch({
    'POST /api/menus': () => jsonResponse(201, { id: 21 }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  const select = within(dialog).getByLabelText('Reuse a previous menu');
  await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3));
  // Oldest slot first, even though the API returns the newest first.
  expect(within(select).getAllByRole('option').slice(1).map((option) => option.value)).toEqual(['13', '12']);
  fireEvent.change(select, { target: { value: '13' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Use this menu' }));

  expect(menuEditor(dialog)).toHaveTextContent('Gnocchi with butter');
  expect(within(dialog).getByLabelText('Price (€, optional)')).toHaveValue(12);

  typeMenu(dialog, 'Gnocchi with sage');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add menu' }));

  await within(dialog).findByText('Menu saved.');
  // Reuse always creates a new menu for this slot: the source menu is untouched.
  const [[, options]] = callsTo(fetchMock, 'POST', '/api/menus');
  expect(JSON.parse(options.body)).toEqual({ slotId: 1, description: 'Gnocchi with sage', price: 12 });
  expect(callsTo(fetchMock, 'PUT', '/api/menus/13')).toHaveLength(0);
});

test('a slot that has started is read-only', async () => {
  const fetchMock = stubFetch();
  const dialog = await openSlot(
    PAST_BUTTON,
    (_, element) => element.tagName === 'P' && element.textContent === 'Old dinner menu',
  );

  expect(within(dialog).getByText(/its menus can no longer be changed/)).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('textbox', { name: 'Menu' })).not.toBeInTheDocument();
  expect(callsTo(fetchMock, 'GET', '/api/menus/history')).toHaveLength(0);
});

test('shows the backend error when the slot has already started', async () => {
  const fetchMock = stubFetch({
    'POST /api/menus': () => jsonResponse(409, { error: 'Slot has already started' }),
  });
  const dialog = await openSlot(FUTURE_BUTTON, 'Polenta and stew');

  typeMenu(dialog, 'Soup');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add menu' }));

  expect(await within(dialog).findByText('Slot has already started')).toBeInTheDocument();
  await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/slots')).toHaveLength(2));
});

test('shows an error when the slots cannot be loaded', async () => {
  stubFetch({ 'GET /api/slots': () => jsonResponse(500, { error: 'Failed to retrieve slots' }) });
  render(<MenusManager />);
  expect(await screen.findByText('Failed to retrieve slots')).toBeInTheDocument();
});

// DIRECT MODAL TESTS

async function renderMenuModal(props = {}) {
  const onClose = vi.fn();

  const view = render(
    <MenuSlotModal
      slot={FUTURE_SLOT}
      onClose={onClose}
      {...props}
    />,
  );

  const dialog = screen.getByRole('dialog');

  await waitFor(() => {
    expect(
      within(dialog).queryByText('Loading menus...'),
    ).not.toBeInTheDocument();
  });

  return { ...view, dialog, onClose };
}

// LOADING ERRORS

test.each([
  [
    new Error('Menus unavailable'),
    'Menus unavailable',
  ],
  [
    {},
    'Could not load the menus of this slot.',
  ],
])(
  'handles errors when loading current menus (%s)',
  async (error, expectedMessage) => {
    stubFetch({
      'GET /api/menus?slotId=1': () => Promise.reject(error),
    });

    const { dialog } = await renderMenuModal();

    expect(within(dialog).getByRole('alert'))
      .toHaveTextContent(expectedMessage);

    expect(
      within(dialog).queryByText('Loading menus...'),
    ).not.toBeInTheDocument();

    expect(
      within(dialog).queryByText('No menu defined for this slot yet.'),
    ).not.toBeInTheDocument();

    expect(
      within(dialog).getByRole('button', { name: 'Add menu' }),
    ).toBeEnabled();
  },
);

test.each([
  [
    new Error('History unavailable'),
    'History unavailable',
  ],
  [
    {},
    'Could not load previous menus.',
  ],
])(
  'handles errors when loading previous menus (%s)',
  async (error, expectedMessage) => {
    stubFetch({
      'GET /api/menus/history': () => Promise.reject(error),
    });

    const { dialog } = await renderMenuModal();

    expect(await within(dialog).findByRole('alert'))
      .toHaveTextContent(expectedMessage);

    expect(
      within(dialog).getByLabelText('Reuse a previous menu'),
    ).toBeDisabled();

    expect(
      within(dialog).getByRole('button', { name: 'Use this menu' }),
    ).toBeDisabled();

    // Current menus remain available despite the history error.
    expect(within(dialog).getByText('Polenta and stew'))
      .toBeInTheDocument();
  },
);

// EMPTY STATES

test('displays empty current menus and empty history', async () => {
  stubFetch({
    'GET /api/menus?slotId=1': () => jsonResponse(200, []),
    'GET /api/menus/history': () => jsonResponse(200, []),
  });

  const { dialog } = await renderMenuModal();

  expect(
    within(dialog).getByText('No menu defined for this slot yet.'),
  ).toBeInTheDocument();

  expect(
    within(dialog).getByRole('option', { name: 'No previous menus' }),
  ).toBeInTheDocument();

  expect(
    within(dialog).getByLabelText('Reuse a previous menu'),
  ).toBeDisabled();

  expect(
    within(dialog).getByRole('button', { name: 'Use this menu' }),
  ).toBeDisabled();

  expect(
    within(dialog).queryByRole('button', { name: 'Edit' }),
  ).not.toBeInTheDocument();
});

// HISTORY SORTING AND PREVIEW

test('sorts previous menus by date, time and ID and handles missing slot data', async () => {
  const longDescription = 'A'.repeat(60);

  const history = [
    {
      id: 33,
      description: longDescription,
      price: '15.00',
      slot: {
        date: '2030-07-01',
        startTime: '12:00:00',
        meal: 'LUNCH',
      },
    },
    {
      id: 32,
      description: 'Earlier menu',
      price: null,
      slot: {
        date: '2030-07-01',
        startTime: '12:00:00',
        meal: 'LUNCH',
      },
    },
    {
      id: 31,
      description: 'Dinner menu',
      slot: {
        date: '2030-07-01',
        startTime: '19:00:00',
        meal: 'DINNER',
      },
    },
    {
      id: 34,
      description: 'Menu without time',
      slot: {
        date: '2030-07-01',
        meal: 'LUNCH',
      },
    },
    {
      id: 35,
      description: 'Oldest menu',
      slot: {
        date: '2030-06-30',
        startTime: '12:00:00',
        meal: 'LUNCH',
      },
    },
    {
      id: 36,
      description: null,
      price: undefined,
    },
    {
      id: 37,
      description: 'Menu\n  without   slot',
      price: null,
    },
  ];

  stubFetch({
    'GET /api/menus/history': () => jsonResponse(200, history),
  });

  const { dialog } = await renderMenuModal();

  const select = within(dialog).getByLabelText(
    'Reuse a previous menu',
  );

  await waitFor(() => {
    expect(within(select).getAllByRole('option'))
      .toHaveLength(8);
  });

  const options = within(select).getAllByRole('option').slice(1);

  expect(options.map(option => option.value)).toEqual([
    '35', '34', '32', '33', '31', '36', '37',
  ]);

  const longOption = options.find(option => option.value === '33');

  expect(longOption).toHaveTextContent(
    `${'A'.repeat(40)}…`,
  );

  const noSlotOption = options.find(option => option.value === '37');

  expect(noSlotOption).toHaveTextContent('Menu without slot');

  // Selecting a menu with missing optional data is still safe.
  fireEvent.change(select, { target: { value: '36' } });

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Use this menu',
  }));

  expect(menuEditor(dialog)).toBeEmptyDOMElement();

  expect(
    within(dialog).getByLabelText('Price (€, optional)'),
  ).toHaveValue(null);

  expect(within(dialog).getByRole('status')).toHaveTextContent(
    'Previous menu copied: you can change it before saving.',
  );
});

// MULTIPLE MENUS AND OPTIONAL DATA

test('renders multiple menus with zero, null and missing prices', async () => {
  stubFetch({
    'GET /api/menus?slotId=1': () => jsonResponse(200, [
      { id: 11, description: 'Soup', price: 0 },
      { id: 12, description: 'Salad', price: null },
      { id: 13, description: null },
    ]),
  });

  const { dialog } = await renderMenuModal();

  const cards = within(dialog).getAllByRole('listitem');

  expect(cards).toHaveLength(3);

  expect(within(cards[0]).getByText('Menu 1'))
    .toBeInTheDocument();

  expect(within(cards[0]).getByText('€0.00'))
    .toBeInTheDocument();

  expect(within(cards[1]).getByText('Menu 2'))
    .toBeInTheDocument();

  expect(within(cards[1]).queryByText(/€/))
    .not.toBeInTheDocument();

  expect(within(cards[2]).getByText('Menu 3'))
    .toBeInTheDocument();

  expect(within(cards[2]).queryByText(/€/))
    .not.toBeInTheDocument();

  // Edit a menu with missing description and price.
  fireEvent.click(within(cards[2]).getByRole('button', {
    name: 'Edit',
  }));

  expect(menuEditor(dialog)).toBeEmptyDOMElement();

  expect(
    within(dialog).getByLabelText('Price (€, optional)'),
  ).toHaveValue(null);

  expect(cards[2]).toHaveClass('menus-card--editing');

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Cancel edit',
  }));

  expect(cards[2]).not.toHaveClass('menus-card--editing');
});

// CANCEL EDITING

test('discards unsaved changes when cancelling menu editing', async () => {
  const fetchMock = stubFetch();

  const { dialog } = await renderMenuModal();

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Edit',
  }));

  expect(within(dialog).getByRole('heading', {
    name: 'Edit the menu',
  })).toBeInTheDocument();

  expect(
    within(dialog).queryByLabelText('Reuse a previous menu'),
  ).not.toBeInTheDocument();

  typeMenu(dialog, 'Unsaved description');

  fireEvent.change(
    within(dialog).getByLabelText('Price (€, optional)'),
    { target: { value: '25' } },
  );

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Cancel edit',
  }));

  expect(within(dialog).getByRole('heading', {
    name: 'Add a menu',
  })).toBeInTheDocument();

  expect(within(dialog).getByText('Polenta and stew'))
    .toBeInTheDocument();

  expect(within(dialog).getByText('€18.50'))
    .toBeInTheDocument();

  expect(menuEditor(dialog)).toBeEmptyDOMElement();

  expect(
    within(dialog).getByLabelText('Price (€, optional)'),
  ).toHaveValue(null);

  expect(callsTo(fetchMock, 'PUT', '/api/menus/11'))
    .toHaveLength(0);
});

// DIALOG DISMISSAL

test('closes the modal only when clicking outside its content', async () => {
  stubFetch();

  const { dialog, onClose } = await renderMenuModal();

  fireEvent.click(within(dialog).getByRole('heading', {
    name: 'Current menus',
  }));

  expect(onClose).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { key: 'Enter' });

  expect(onClose).not.toHaveBeenCalled();

  // Clicking the outer modal container dismisses it.
  fireEvent.click(dialog);

  expect(onClose).toHaveBeenCalledTimes(1);
});

test('allows closing the read-only modal using its footer button', async () => {
  const fetchMock = stubFetch();

  const { dialog, onClose } = await renderMenuModal({
    slot: PAST_SLOT,
  });

  expect(within(dialog).getByText('Past'))
    .toBeInTheDocument();

  const closeButtons = within(dialog).getAllByRole('button', {
    name: 'Close',
    exact: true,
  });

  expect(closeButtons).toHaveLength(2);

  fireEvent.click(closeButtons[1]);

  expect(onClose).toHaveBeenCalledTimes(1);

  expect(callsTo(fetchMock, 'GET', '/api/menus/history'))
    .toHaveLength(0);
});

// PENDING SAVE

test('prevents closing the modal and duplicate submissions while saving', async () => {
  let resolveSave;

  const fetchMock = stubFetch({
    'POST /api/menus': () => new Promise(resolve => {
      resolveSave = resolve;
    }),
  });

  const { dialog, onClose } = await renderMenuModal();

  typeMenu(dialog, 'Vegetable soup');

  fireEvent.change(
    within(dialog).getByLabelText('Price (€, optional)'),
    { target: { value: '0' } },
  );

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Add menu',
  }));

  const savingButton = within(dialog).getByRole('button', {
    name: 'Saving...',
  });

  expect(savingButton).toBeDisabled();

  expect(within(dialog).getByRole('button', {
    name: 'Close',
  })).toBeDisabled();

  expect(within(dialog).getByRole('button', {
    name: 'Edit',
  })).toBeDisabled();

  expect(within(dialog).getByRole('button', {
    name: 'Delete',
  })).toBeDisabled();

  expect(
    within(dialog).getByLabelText('Price (€, optional)'),
  ).toBeDisabled();

  expect(
    within(dialog).getByLabelText('Reuse a previous menu'),
  ).toBeDisabled();

  expect(menuEditor(dialog))
    .toHaveAttribute('aria-disabled', 'true');

  fireEvent.click(savingButton);
  fireEvent.click(dialog);
  fireEvent.keyDown(window, { key: 'Escape' });

  expect(onClose).not.toHaveBeenCalled();

  expect(callsTo(fetchMock, 'POST', '/api/menus'))
    .toHaveLength(1);

  resolveSave({
    ok: true,
    status: 201,
    json: async () => ({ id: 20 }),
  });

  expect(await within(dialog).findByText('Menu saved.'))
    .toBeInTheDocument();

  await waitFor(() => {
    expect(within(dialog).getByRole('button', {
      name: 'Add menu',
    })).toBeEnabled();
  });

  const [[, options]] = callsTo(fetchMock, 'POST', '/api/menus');

  expect(JSON.parse(options.body)).toEqual({
    slotId: FUTURE_SLOT.id,
    description: 'Vegetable soup',
    price: 0,
  });

  fireEvent.click(dialog);

  expect(onClose).toHaveBeenCalledTimes(1);
});

// SAVE ERRORS

test.each([
  [
    new Error('Menu service unavailable'),
    'Menu service unavailable',
  ],
  [
    {},
    'Could not save the menu.',
  ],
])(
  'preserves form data when saving fails (%s)',
  async (error, expectedMessage) => {
    const onSlotStarted = vi.fn();

    stubFetch({
      'POST /api/menus': () => Promise.reject(error),
    });

    const { dialog } = await renderMenuModal({ onSlotStarted });

    typeMenu(dialog, 'Vegetable soup');

    fireEvent.change(
      within(dialog).getByLabelText('Price (€, optional)'),
      { target: { value: '10' } },
    );

    fireEvent.click(within(dialog).getByRole('button', {
      name: 'Add menu',
    }));

    expect(await within(dialog).findByRole('alert'))
      .toHaveTextContent(expectedMessage);

    expect(menuEditor(dialog))
      .toHaveTextContent('Vegetable soup');

    expect(
      within(dialog).getByLabelText('Price (€, optional)'),
    ).toHaveValue(10);

    expect(within(dialog).getByRole('button', {
      name: 'Add menu',
    })).toBeEnabled();

    expect(onSlotStarted).not.toHaveBeenCalled();
  },
);

test('handles a save conflict without an optional callback', async () => {
  stubFetch({
    'POST /api/menus': () => jsonResponse(409, {
      error: 'Slot has already started',
    }),
  });

  const { dialog } = await renderMenuModal();

  typeMenu(dialog, 'Soup');

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Add menu',
  }));

  expect(await within(dialog).findByRole('alert'))
    .toHaveTextContent('Slot has already started');

  expect(within(dialog).getByRole('button', {
    name: 'Add menu',
  })).toBeEnabled();
});

// DELETE WHILE EDITING

test('resets the form when deleting the menu currently being edited', async () => {
  let menus = [FUTURE_MENU];

  const fetchMock = stubFetch({
    'GET /api/menus?slotId=1': () => jsonResponse(200, menus),

    'DELETE /api/menus/11': () => {
      menus = [];
      return jsonResponse(204, null);
    },
  });

  const { dialog } = await renderMenuModal();

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Edit',
  }));

  typeMenu(dialog, 'Unsaved menu');

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Delete',
  }));

  fireEvent.click(screen.getByRole('button', {
    name: 'Delete menu',
  }));

  expect(await within(dialog).findByText('Menu deleted.'))
    .toBeInTheDocument();

  expect(await within(dialog).findByText(
    'No menu defined for this slot yet.',
  )).toBeInTheDocument();

  expect(menuEditor(dialog)).toBeEmptyDOMElement();

  expect(
    within(dialog).getByLabelText('Price (€, optional)'),
  ).toHaveValue(null);

  expect(within(dialog).getByRole('button', {
    name: 'Add menu',
  })).toBeEnabled();

  expect(within(dialog).queryByRole('button', {
    name: 'Cancel edit',
  })).not.toBeInTheDocument();

  expect(callsTo(fetchMock, 'DELETE', '/api/menus/11'))
    .toHaveLength(1);

  expect(callsTo(fetchMock, 'PUT', '/api/menus/11'))
    .toHaveLength(0);
});

// PENDING DELETION

test('prevents dismissal and duplicate deletion while deleting a menu', async () => {
  let resolveDelete;

  const fetchMock = stubFetch({
    'DELETE /api/menus/11': () => new Promise(resolve => {
      resolveDelete = resolve;
    }),
  });

  const { dialog, onClose } = await renderMenuModal();

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Delete',
  }));

  const confirmation = screen.getByRole('alertdialog');

  fireEvent.click(within(confirmation).getByRole('button', {
    name: 'Delete menu',
  }));

  const deletingButton = within(confirmation).getByRole('button', {
    name: 'Deleting...',
  });

  const keepButton = within(confirmation).getByRole('button', {
    name: 'Keep menu',
  });

  expect(deletingButton).toBeDisabled();
  expect(keepButton).toBeDisabled();

  expect(within(dialog).getByRole('button', {
    name: 'Close',
  })).toBeDisabled();

  fireEvent.click(deletingButton);
  fireEvent.click(keepButton);
  fireEvent.click(dialog);
  fireEvent.keyDown(window, { key: 'Escape' });

  expect(confirmation).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();

  expect(callsTo(fetchMock, 'DELETE', '/api/menus/11'))
    .toHaveLength(1);

  resolveDelete({
    ok: true,
    status: 204,
    json: async () => null,
  });

  expect(await within(dialog).findByText('Menu deleted.'))
    .toBeInTheDocument();

  expect(screen.queryByRole('alertdialog'))
    .not.toBeInTheDocument();
});

// DELETE ERRORS

test.each([
  [
    new Error('Deletion unavailable'),
    'Deletion unavailable',
  ],
  [
    {},
    'Could not delete the menu.',
  ],
])(
  'handles deletion failures and clears errors on retry (%s)',
  async (error, expectedMessage) => {
    let attempts = 0;
    const onSlotStarted = vi.fn();

    const fetchMock = stubFetch({
      'DELETE /api/menus/11': () => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(error);
        }

        return jsonResponse(204, null);
      },
    });

    const { dialog } = await renderMenuModal({
      onSlotStarted,
    });

    fireEvent.click(within(dialog).getByRole('button', {
      name: 'Delete',
    }));

    const confirmation = screen.getByRole('alertdialog');

    fireEvent.click(within(confirmation).getByRole('button', {
      name: 'Delete menu',
    }));

    expect(await within(confirmation).findByRole('alert'))
      .toHaveTextContent(expectedMessage);

    expect(within(confirmation).getByRole('button', {
      name: 'Keep menu',
    })).toBeEnabled();

    expect(onSlotStarted).not.toHaveBeenCalled();

    expect(within(dialog).getByText('Polenta and stew'))
      .toBeInTheDocument();

    // Cancel and reopen: the previous error must be cleared.
    fireEvent.click(within(confirmation).getByRole('button', {
      name: 'Keep menu',
    }));

    fireEvent.click(within(dialog).getByRole('button', {
      name: 'Delete',
    }));

    const reopened = screen.getByRole('alertdialog');

    expect(within(reopened).queryByRole('alert'))
      .not.toBeInTheDocument();

    fireEvent.click(within(reopened).getByRole('button', {
      name: 'Delete menu',
    }));

    expect(await within(dialog).findByText('Menu deleted.'))
      .toBeInTheDocument();

    expect(callsTo(fetchMock, 'DELETE', '/api/menus/11'))
      .toHaveLength(2);
  },
);

test('handles a deletion conflict without an optional callback', async () => {
  stubFetch({
    'DELETE /api/menus/11': () => jsonResponse(409, {
      error: 'Slot has already started',
    }),
  });

  const { dialog } = await renderMenuModal();

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Delete',
  }));

  fireEvent.click(screen.getByRole('button', {
    name: 'Delete menu',
  }));

  const confirmation = screen.getByRole('alertdialog');

  expect(await within(confirmation).findByRole('alert'))
    .toHaveTextContent('Slot has already started');

  expect(within(confirmation).getByRole('button', {
    name: 'Keep menu',
  })).toBeEnabled();
});

// INITIAL LOADING AND EMPTY STATE

test('displays the loading state before showing an empty calendar', async () => {
  let resolveRequest;

  const fetchMock = stubFetch({
    'GET /api/slots': () => new Promise(resolve => {
      resolveRequest = resolve;
    }),
  });

  render(<MenusManager />);

  expect(screen.getByText('Loading slots...'))
    .toBeInTheDocument();

  expect(screen.queryByText(/No slots scheduled/))
    .not.toBeInTheDocument();

  resolveRequest(await jsonResponse(200, []));

  expect(await screen.findByText(
    'No slots scheduled for this week. Use the arrows to browse another week.',
  )).toBeInTheDocument();

  expect(screen.queryByText('Loading slots...'))
    .not.toBeInTheDocument();

  expect(screen.queryByRole('alert'))
    .not.toBeInTheDocument();

  expect(callsTo(fetchMock, 'GET', '/api/slots'))
    .toHaveLength(1);
});


// LOADING ERRORS AND RETRY

test.each([
  [
    new Error('Slots unavailable'),
    'Slots unavailable',
  ],
  [
    {},
    'Could not load the slots.',
  ],
])(
  'handles loading errors and allows retrying (%s)',
  async (error, expectedMessage) => {
    let attempts = 0;

    const fetchMock = stubFetch({
      'GET /api/slots': () => {
        attempts += 1;

        if (attempts === 1) {
          return Promise.reject(error);
        }

        return jsonResponse(200, [FUTURE_SLOT, PAST_SLOT]);
      },
    });

    render(<MenusManager />);

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(expectedMessage);

    expect(screen.queryByText(/No slots scheduled/))
      .not.toBeInTheDocument();

    expect(screen.queryByText('Loading slots...'))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {
      name: 'Retry',
    }));

    expect(await screen.findByRole('button', {
      name: FUTURE_BUTTON,
    })).toBeInTheDocument();

    expect(screen.getByRole('button', {
      name: PAST_BUTTON,
    })).toBeInTheDocument();

    expect(screen.queryByRole('alert'))
      .not.toBeInTheDocument();

    expect(callsTo(fetchMock, 'GET', '/api/slots'))
      .toHaveLength(2);
  },
);


// SLOT ORDERING AND STATUS

test('sorts slots by date and start time and displays their status', async () => {
  const closedSlot = {
    ...FUTURE_SLOT,
    id: 3,
    startTime: '15:00:00',
    status: 'CLOSED',
  };

  const dinnerSlot = {
    ...FUTURE_SLOT,
    id: 4,
    startTime: '19:00:00',
    duration: 90,
    meal: 'DINNER',
  };

  stubFetch({
    'GET /api/slots': () => jsonResponse(200, [
      dinnerSlot,
      closedSlot,
      PAST_SLOT,
      FUTURE_SLOT,
    ]),
  });

  render(<MenusManager />);

  await screen.findByRole('button', {
    name: FUTURE_BUTTON,
  });

  const buttons = screen.getAllByRole('button', {
    name: /^Manage menu /,
  });

  expect(buttons.map(button =>
    button.getAttribute('aria-label'),
  )).toEqual([
    'Manage menu 2030-07-09 19:00 DINNER',
    'Manage menu 2030-07-10 12:00 LUNCH',
    'Manage menu 2030-07-10 15:00 LUNCH',
    'Manage menu 2030-07-10 19:00 DINNER',
  ]);

  const pastRow = buttons[0].closest('li');
  const openRow = buttons[1].closest('li');
  const closedRow = buttons[2].closest('li');

  expect(pastRow).toHaveClass('menus-slot--past');

  expect(within(pastRow).getByText('Past'))
    .toBeInTheDocument();

  expect(buttons[0]).toHaveTextContent('View menu');

  expect(within(openRow).getByText('Open'))
    .toBeInTheDocument();

  expect(within(closedRow).getByText('Closed'))
    .toBeInTheDocument();

  expect(buttons[2]).toHaveTextContent('Manage menu');

  expect(pastRow.querySelector('.bi-moon-stars'))
    .toBeInTheDocument();

  expect(openRow.querySelector('.bi-sun'))
    .toBeInTheDocument();

  expect(within(buttons[3].closest('li'))
    .getByText('19:00 – 20:30'))
    .toBeInTheDocument();
});


// WEEK NAVIGATION

test('navigates between weeks without reloading slots', async () => {
  const previousSlot = {
    ...FUTURE_SLOT,
    id: 3,
    date: '2030-07-07',
  };

  const mondaySlot = {
    ...FUTURE_SLOT,
    id: 4,
    date: '2030-07-08',
  };

  const sundaySlot = {
    ...FUTURE_SLOT,
    id: 5,
    date: '2030-07-14',
  };

  const nextSlot = {
    ...FUTURE_SLOT,
    id: 6,
    date: '2030-07-15',
  };

  const fetchMock = stubFetch({
    'GET /api/slots': () => jsonResponse(200, [
      previousSlot,
      mondaySlot,
      FUTURE_SLOT,
      sundaySlot,
      nextSlot,
    ]),
  });

  render(<MenusManager />);

  await screen.findByRole('button', {
    name: FUTURE_BUTTON,
  });

  const thisWeek = screen.getByRole('button', {
    name: 'This week',
  });

  const previousWeek = screen.getByRole('button', {
    name: 'Previous week',
  });

  const nextWeek = screen.getByRole('button', {
    name: 'Next week',
  });

  expect(thisWeek).toHaveAttribute('aria-pressed', 'true');

  // Both boundaries of the current week are included.
  expect(screen.getByRole('button', {
    name: /Manage menu 2030-07-08/,
  })).toBeInTheDocument();

  expect(screen.getByRole('button', {
    name: /Manage menu 2030-07-14/,
  })).toBeInTheDocument();

  expect(screen.queryByRole('button', {
    name: /Manage menu 2030-07-07/,
  })).not.toBeInTheDocument();

  expect(screen.queryByRole('button', {
    name: /Manage menu 2030-07-15/,
  })).not.toBeInTheDocument();

  // Previous week.
  fireEvent.click(previousWeek);

  expect(thisWeek).toHaveAttribute('aria-pressed', 'false');

  expect(screen.getByRole('button', {
    name: /Manage menu 2030-07-07/,
  })).toBeInTheDocument();

  expect(screen.queryByRole('button', {
    name: FUTURE_BUTTON,
  })).not.toBeInTheDocument();

  // Return to the current week.
  fireEvent.click(nextWeek);

  expect(thisWeek).toHaveAttribute('aria-pressed', 'true');

  expect(screen.getByRole('button', {
    name: FUTURE_BUTTON,
  })).toBeInTheDocument();

  // Next week.
  fireEvent.click(nextWeek);

  expect(thisWeek).toHaveAttribute('aria-pressed', 'false');

  expect(screen.getByRole('button', {
    name: /Manage menu 2030-07-15/,
  })).toBeInTheDocument();

  // A week without slots.
  fireEvent.click(nextWeek);

  expect(screen.getByText(/No slots scheduled for this week/))
    .toBeInTheDocument();

  expect(screen.queryByRole('button', {
    name: /^Manage menu /,
  })).not.toBeInTheDocument();

  // Reset the calendar to the current week.
  fireEvent.click(thisWeek);

  expect(thisWeek).toHaveAttribute('aria-pressed', 'true');

  expect(screen.getByRole('button', {
    name: FUTURE_BUTTON,
  })).toBeInTheDocument();

  expect(screen.queryByText(/No slots scheduled/))
    .not.toBeInTheDocument();

  // Navigation is entirely client-side.
  expect(callsTo(fetchMock, 'GET', '/api/slots'))
    .toHaveLength(1);
});


// REFRESH AFTER A BOOKING SLOT HAS STARTED

test('handles a selected slot disappearing during a refresh', async () => {
  let slotRequests = 0;

  const fetchMock = stubFetch({
    'GET /api/slots': () => {
      slotRequests += 1;

      return jsonResponse(
        200,
        slotRequests === 1
          ? [FUTURE_SLOT, PAST_SLOT]
          : [PAST_SLOT],
      );
    },

    'POST /api/menus': () => jsonResponse(409, {
      error: 'Slot has already started',
    }),
  });

  const dialog = await openSlot(
    FUTURE_BUTTON,
    'Polenta and stew',
  );

  typeMenu(dialog, 'Vegetable soup');

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Add menu',
  }));

  await waitFor(() => {
    expect(screen.queryByRole('dialog'))
      .not.toBeInTheDocument();
  });

  expect(screen.queryByRole('button', {
    name: FUTURE_BUTTON,
  })).not.toBeInTheDocument();

  expect(screen.getByRole('button', {
    name: PAST_BUTTON,
  })).toBeInTheDocument();

  expect(callsTo(fetchMock, 'GET', '/api/slots'))
    .toHaveLength(2);
});

// SLOT START VALIDATION

test('considers a slot started exactly at its start time', () => {
  const start = new Date(
    `${FUTURE_SLOT.date}T${FUTURE_SLOT.startTime}`,
  ).getTime();

  expect(hasStarted(FUTURE_SLOT, start - 1)).toBe(false);
  expect(hasStarted(FUTURE_SLOT, start)).toBe(true);
  expect(hasStarted(FUTURE_SLOT, start + 1)).toBe(true);
});

test.each([
  { date: 'invalid-date' },
  { startTime: 'invalid-time' },
  { date: undefined },
  { startTime: undefined },
])(
  'treats slots with invalid start information as started (%j)',
  overrides => {
    expect(hasStarted({
      ...FUTURE_SLOT,
      ...overrides,
    })).toBe(true);
  },
);


// SHORT TIME FORMATTING

test.each([
  ['12:30:00', '12:30'],
  ['19:00', '19:00'],
  ['', ''],
  [null, ''],
  [undefined, ''],
])('formats short times (%j)', (value, expected) => {
  expect(shortTime(value)).toBe(expected);
});


// TIME RANGE FORMATTING

test.each([
  ['12:00:00', 60, '12:00 – 13:00'],
  ['12:30:00', 90, '12:30 – 14:00'],
  ['23:30:00', 90, '23:30 – 01:00'],
  ['23:00:00', 60, '23:00 – 00:00'],
  ['09:05:00', 5, '09:05 – 09:10'],
  ['12:00:00', '90', '12:00 – 13:30'],
  ['12:00:00', 0, '12:00 – 12:00'],
  ['12:00:00', null, '12:00 – 12:00'],
  ['12:00:00', undefined, '12:00 – 12:00'],
])(
  'formats time ranges (%j, %j)',
  (startTime, duration, expected) => {
    expect(formatTimeRange(startTime, duration))
      .toBe(expected);
  },
);

test.each([
  ['invalid', 'inval'],
  ['ab:30', 'ab:30'],
  ['12:ab', '12:ab'],
  ['12', '12'],
  ['', ''],
  [null, ''],
  [undefined, ''],
])(
  'falls back to the short time when the start time is invalid (%j)',
  (startTime, expected) => {
    expect(formatTimeRange(startTime, 60))
      .toBe(expected);
  },
);


// MEAL LABELS

test.each([
  ['LUNCH', 'Lunch'],
  ['DINNER', 'Dinner'],
  ['BREAKFAST', 'BREAKFAST'],
  ['', ''],
  [null, ''],
  [undefined, ''],
])('formats meal labels (%j)', (meal, expected) => {
  expect(mealLabel(meal)).toBe(expected);
});


// MEAL ICONS

test.each([
  ['LUNCH', 'bi-sun'],
  ['DINNER', 'bi-moon-stars'],
  ['UNKNOWN', 'bi-moon-stars'],
  [null, 'bi-moon-stars'],
])('selects the meal icon (%j)', (meal, expected) => {
  expect(mealIcon(meal)).toBe(expected);
});


// DATE FORMATTING

test('formats local dates and date keys consistently', () => {
  const date = new Date(2030, 6, 10, 12, 0, 0);

  const expected = date.toLocaleDateString('en-GB', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  expect(readableDate(date)).toBe(expected);

  expect(readableDateKey('2030-07-10')).toBe(expected);
});