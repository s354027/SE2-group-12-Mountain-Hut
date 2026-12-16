import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import HikePartyEditor from '../src/components/HikePartyEditor.jsx';

// MH-23: the party can be provided and updated until the hike starts.

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

const plannedHike = {
  id: 7,
  destination: 'Rifugio Quintino Sella',
  departureTime: '2099-07-14T06:00:00.000Z',
  expectedReturnTime: '2099-07-14T18:00:00.000Z',
  status: 'ONGOING',
  partySize: 3,
  partyMembers: [{ id: 1, firstName: 'Anna', lastName: 'Rossi', phone: '333' }],
};

function renderEditor(hike = plannedHike, onHikeUpdated = vi.fn()) {
  const view = render(<HikePartyEditor hike={hike} onHikeUpdated={onHikeUpdated} />);
  const dialog = view.container.querySelector('dialog');
  if (dialog) {
    dialog.showModal = vi.fn(function () { this.setAttribute('open', ''); });
    dialog.close = vi.fn(function () { this.removeAttribute('open'); });
  }
  return { ...view, dialog, onHikeUpdated };
}

function openEditor(dialog, name = 'Edit party') {
  fireEvent.click(screen.getByRole('button', { name }));
  expect(dialog).toHaveAttribute('open');
}

async function save(dialog) {
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save party' }));
  });
}

// Opens the editor and starts a save that never resolves on its own, for
// tests that need to inspect the pending state before completing it.
function startSaving() {
  let resolveRequest;
  vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { resolveRequest = resolve; })));
  const { dialog } = renderEditor();
  openEditor(dialog);

  fireEvent.click(within(dialog).getByRole('button', { name: 'Save party' }));

  return { dialog, resolveRequest };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HikePartyEditor', () => {
  it('is not available once the hike has started', () => {
    const { container } = render(
      <HikePartyEditor hike={{ ...plannedHike, departureTime: '2000-01-01T06:00:00.000Z' }} onHikeUpdated={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it.each(['RETURNED', 'CANCELLED'])('is not available for a %s hike', (status) => {
    const { container } = render(<HikePartyEditor hike={{ ...plannedHike, status }} onHikeUpdated={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('offers to add a party when none was given', () => {
    renderEditor({ ...plannedHike, partySize: null, partyMembers: [] });

    expect(screen.getByRole('button', { name: 'Add party' })).toBeInTheDocument();
  });

  it('opens the dialog prefilled with the current party', () => {
    const { dialog } = renderEditor();

    openEditor(dialog);

    expect(within(dialog).getByLabelText('Party size (including you)')).toHaveValue(3);
    expect(within(dialog).getByLabelText('Party member 1 first name')).toHaveValue('Anna');
    expect(within(dialog).getByLabelText('Party member 1 last name')).toHaveValue('Rossi');
    expect(within(dialog).getByLabelText('Party member 1 phone')).toHaveValue('333');
  });

  it('saves the updated party and passes the updated hike back', async () => {
    const updatedHike = {
      ...plannedHike,
      partySize: 4,
      partyMembers: [
        { id: 2, firstName: 'Anna', lastName: 'Rossi', phone: '333' },
        { id: 3, firstName: 'Marco', lastName: 'Bianchi', phone: null },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, updatedHike));
    vi.stubGlobal('fetch', fetchMock);
    const { dialog, onHikeUpdated } = renderEditor();
    openEditor(dialog);

    fireEvent.change(within(dialog).getByLabelText('Party size (including you)'), { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add party member' }));
    fireEvent.change(within(dialog).getByLabelText('Party member 2 first name'), { target: { value: ' Marco ' } });
    fireEvent.change(within(dialog).getByLabelText('Party member 2 last name'), { target: { value: 'Bianchi' } });
    await save(dialog);

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/hikes/${plannedHike.id}/party`);
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body)).toEqual({
      partySize: 4,
      members: [
        { firstName: 'Anna', lastName: 'Rossi', phone: '333' },
        { firstName: 'Marco', lastName: 'Bianchi', phone: null },
      ],
    });
    expect(onHikeUpdated).toHaveBeenCalledWith(updatedHike);
    expect(dialog.close).toHaveBeenCalled();
  });

  it('clears the party when the party size is emptied and no member is listed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ...plannedHike, partySize: null, partyMembers: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { dialog } = renderEditor();
    openEditor(dialog);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove party member 1' }));
    fireEvent.change(within(dialog).getByLabelText('Party size (including you)'), { target: { value: '' } });
    await save(dialog);

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ partySize: null, members: [] });
  });

  it('shows client-side errors without calling the server', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { dialog, onHikeUpdated } = renderEditor();
    openEditor(dialog);

    fireEvent.change(within(dialog).getByLabelText('Party member 1 last name'), { target: { value: '' } });
    await save(dialog);

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter first and last name for every party member.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onHikeUpdated).not.toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');
  });

  it('shows the server error when the hike has already started', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(409, {
      error: 'Hike has already started: party details can no longer be changed',
    })));
    const { dialog, onHikeUpdated } = renderEditor();
    openEditor(dialog);

    await save(dialog);

    expect(within(dialog).getByRole('alert'))
      .toHaveTextContent('Hike has already started: party details can no longer be changed');
    expect(onHikeUpdated).not.toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');
  });

  it('disables the actions while saving', async () => {
    const { dialog, resolveRequest } = startSaving();

    expect(within(dialog).getByRole('button', { name: 'Saving...' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled();

    await act(async () => {
      resolveRequest({ ok: true, status: 200, json: async () => plannedHike });
    });
  });

  it('rejects a successful response for the wrong hike (MH-210)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { ...plannedHike, id: 999 })));
    const { dialog, onHikeUpdated } = renderEditor();
    openEditor(dialog);

    await save(dialog);

    expect(within(dialog).getByRole('alert'))
      .toHaveTextContent('Could not verify the updated party. Please refresh the page.');
    expect(onHikeUpdated).not.toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');
  });

  it('prevents native dialog dismissal while saving (MH-210)', async () => {
    const { dialog, resolveRequest } = startSaving();

    const cancelEvent = new Event('cancel', { bubbles: true, cancelable: true });
    fireEvent(dialog, cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);

    await act(async () => {
      resolveRequest(jsonResponse(200, plannedHike));
    });
  });

  it('discards unsaved changes when reopened', () => {
    const { dialog } = renderEditor();
    openEditor(dialog);

    fireEvent.change(within(dialog).getByLabelText('Party size (including you)'), { target: { value: '9' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    openEditor(dialog);

    expect(within(dialog).getByLabelText('Party size (including you)')).toHaveValue(3);
  });
});
