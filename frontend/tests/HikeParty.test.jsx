import { describe, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  HikePartyFields,
  HikePartySummary,
  MAX_PARTY_SIZE,
  buildPartyPayload,
  emptyParty,
  maxListedMembers,
  partyFormFromHike,
} from '../src/components/HikeParty.jsx';

// MH-23: the party size includes the registering hiker, members are known
// people described by first name, last name and an optional phone number.

function member(firstName, lastName = 'Rossi', phone = '') {
  return { firstName, lastName, phone };
}

describe('buildPartyPayload', () => {
  test('accepts no party information', () => {
    expect(buildPartyPayload(emptyParty())).toEqual({ party: { partySize: null, members: [] } });
  });

  test('accepts a party size without member details', () => {
    expect(buildPartyPayload({ partySize: '4', members: [] })).toEqual({
      party: { partySize: 4, members: [] },
    });
  });

  test('accepts a partial list of members, trimming values and dropping empty rows', () => {
    const result = buildPartyPayload({
      partySize: ' 4 ',
      members: [
        member('  Anna ', ' Rossi ', ' +39 333 1234567 '),
        member('', '', ''),
        member('Marco', 'Bianchi', '   '),
      ],
    });

    expect(result).toEqual({
      party: {
        partySize: 4,
        members: [
          { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' },
          { firstName: 'Marco', lastName: 'Bianchi', phone: null },
        ],
      },
    });
  });

  test('accepts exactly partySize - 1 members', () => {
    const result = buildPartyPayload({ partySize: '3', members: [member('Anna'), member('Marco')] });

    expect(result.party.members).toHaveLength(2);
  });

  test('rejects more members than the party size allows (the hiker is counted)', () => {
    expect(buildPartyPayload({ partySize: '2', members: [member('Anna'), member('Marco')] })).toEqual({
      error: 'A party of 2 can list at most 1 other person (the party size includes you).',
    });
    expect(buildPartyPayload({ partySize: '1', members: [member('Anna')] })).toEqual({
      error: 'A party of 1 can list at most 0 other people (the party size includes you).',
    });
  });

  test('rejects members without a party size', () => {
    expect(buildPartyPayload({ partySize: '', members: [member('Anna')] })).toEqual({
      error: 'Enter the party size before adding party members.',
    });
  });

  test.each(['0', '-2', '1.5', 'abc', String(MAX_PARTY_SIZE + 1)])('rejects party size %s', (partySize) => {
    expect(buildPartyPayload({ partySize, members: [] })).toEqual({
      error: `Party size must be a whole number between 1 and ${MAX_PARTY_SIZE}.`,
    });
  });

  test.each([
    ['a first name', member('', 'Rossi')],
    ['a last name', member('Anna', '  ')],
    ['a name (phone only)', member('', '', '333')],
  ])('rejects a member without %s', (_label, invalidMember) => {
    expect(buildPartyPayload({ partySize: '3', members: [invalidMember] })).toEqual({
      error: 'Enter first and last name for every party member.',
    });
  });
});

describe('party form helpers', () => {
  test('builds the form state from a registered hike', () => {
    expect(partyFormFromHike({
      partySize: 3,
      partyMembers: [{ id: 1, firstName: 'Anna', lastName: 'Rossi', phone: null }],
    })).toEqual({
      partySize: '3',
      members: [{ firstName: 'Anna', lastName: 'Rossi', phone: '' }],
    });
    expect(partyFormFromHike({ partySize: null })).toEqual({ partySize: '', members: [] });
  });

  test.each([['', 0], ['1', 0], ['3', 2], ['abc', 0], ['500', MAX_PARTY_SIZE - 1]])(
    'party size %j allows %i listed members',
    (partySize, expected) => {
      expect(maxListedMembers(partySize)).toBe(expected);
    },
  );
});

function PartyForm({ initial = emptyParty(), onChangeSpy = () => {} }) {
  const [party, setParty] = useState(initial);
  return (
    <HikePartyFields
      value={party}
      onChange={(next) => {
        onChangeSpy(next);
        setParty(next);
      }}
    />
  );
}

describe('HikePartyFields', () => {
  test('only allows adding members once the party size is known', () => {
    render(<PartyForm />);
    const addButton = screen.getByRole('button', { name: 'Add party member' });

    expect(addButton).toBeDisabled();
    expect(screen.getByText('Enter the party size to add the people you know.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Party size (including you)'), { target: { value: '3' } });

    expect(addButton).toBeEnabled();
    expect(screen.getByText('You can add up to 2 other people.')).toBeInTheDocument();
  });

  test('does not let the hiker list more than partySize - 1 members', () => {
    render(<PartyForm initial={{ partySize: '3', members: [] }} />);
    const addButton = screen.getByRole('button', { name: 'Add party member' });

    fireEvent.click(addButton);
    fireEvent.click(addButton);

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(addButton).toBeDisabled();
  });

  test('explains that a party of 1 has no other members', () => {
    render(<PartyForm initial={{ partySize: '1', members: [] }} />);

    expect(screen.getByRole('button', { name: 'Add party member' })).toBeDisabled();
    expect(screen.getByText('A party of 1 is just you: no other people to add.')).toBeInTheDocument();
  });

  test('edits the fields of each member', () => {
    const onChangeSpy = vi.fn();
    render(<PartyForm initial={{ partySize: '3', members: [member('', '', '')] }} onChangeSpy={onChangeSpy} />);

    fireEvent.change(screen.getByLabelText('Party member 1 first name'), { target: { value: 'Anna' } });
    fireEvent.change(screen.getByLabelText('Party member 1 last name'), { target: { value: 'Rossi' } });
    fireEvent.change(screen.getByLabelText('Party member 1 phone'), { target: { value: '333' } });

    expect(onChangeSpy).toHaveBeenLastCalledWith({
      partySize: '3',
      members: [{ firstName: 'Anna', lastName: 'Rossi', phone: '333' }],
    });
  });

  test('removes the selected member only', () => {
    render(<PartyForm initial={{ partySize: '4', members: [member('Anna'), member('Marco'), member('Carla')] }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove party member 2' }));

    expect(screen.getByLabelText('Party member 1 first name')).toHaveValue('Anna');
    expect(screen.getByLabelText('Party member 2 first name')).toHaveValue('Carla');
    expect(screen.queryByLabelText('Party member 3 first name')).not.toBeInTheDocument();
  });

  test('disables every field while saving', () => {
    render(
      <HikePartyFields value={{ partySize: '3', members: [member('Anna')] }} onChange={() => {}} disabled />,
    );

    expect(screen.getByRole('group', { name: 'Your party (optional)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add party member' })).toBeDisabled();
  });
});

describe('HikePartySummary', () => {
  test('says when no party information was given', () => {
    render(<HikePartySummary hike={{ partySize: null, partyMembers: [] }} />);

    expect(screen.getByRole('heading', { name: 'Party' })).toBeInTheDocument();
    expect(screen.getByText('Not specified')).toBeInTheDocument();
  });

  test('shows the size, the known members with their phone and how many are not named', () => {
    render(
      <HikePartySummary
        hike={{
          partySize: 4,
          partyMembers: [
            { id: 1, firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' },
            { id: 2, firstName: 'Marco', lastName: 'Bianchi', phone: null },
          ],
        }}
      />,
    );

    expect(screen.getByText('4 people (including the registering hiker)')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Anna Rossi · +39 333 1234567');
    expect(within(items[0]).getByRole('link', { name: '+39 333 1234567' }))
      .toHaveAttribute('href', 'tel:+39 333 1234567');
    expect(items[1]).toHaveTextContent('Marco Bianchi');
    expect(within(items[1]).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('1 person not named')).toBeInTheDocument();
  });

  test('describes a solo hike', () => {
    render(<HikePartySummary hike={{ partySize: 1, partyMembers: [] }} />);

    expect(screen.getByText('1 person (only the registering hiker)')).toBeInTheDocument();
    expect(screen.queryByText(/not named/)).not.toBeInTheDocument();
  });

  test('handles hikes returned without party fields', () => {
    render(<HikePartySummary hike={{}} />);

    expect(screen.getByText('Not specified')).toBeInTheDocument();
  });
});
