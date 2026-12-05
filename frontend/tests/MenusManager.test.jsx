import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import MenusManager from '../src/pages/staff/MenusManager.jsx';
import { formatTimeRange, hasStarted } from '../src/pages/staff/menuSlots.js';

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
