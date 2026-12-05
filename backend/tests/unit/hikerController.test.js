import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Op } from 'sequelize';

const { getHikerBookingsService } = vi.hoisted(() => ({
  getHikerBookingsService: vi.fn()
}));

vi.mock('../../src/services/bookingService.js', () => {
  class BookingError extends Error {
    constructor(status, message) {
      super(message);
      this.name = 'BookingError';
      this.status = status;
    }
  }

  return {
    BookingError,
    getHikerBookings: getHikerBookingsService
  };
});

import { createHikerController } from '../../src/controllers/hikerController.js';
import { BookingError } from '../../src/services/bookingService.js';

function createResponse() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function createController() {
  return createHikerController({ User: {}, sequelize: {} }).getHikerBookings;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getHikerBookings controller', () => {
  it('returns all bookings by default', async () => {
    const bookings = [{ id: 21, slotId: 6 }];
    getHikerBookingsService.mockResolvedValue(bookings);
    const res = createResponse();

    await createController()({ params: { id: '7' }, query: {} }, res);

    expect(getHikerBookingsService).toHaveBeenCalledWith(7, { upcomingOnly: false });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(bookings);
  });

  it('enables the future-slot filter when upcoming=true is requested', async () => {
    getHikerBookingsService.mockResolvedValue([]);
    const res = createResponse();

    await createController()({ params: { id: '7' }, query: { upcoming: 'true' } }, res);

    expect(getHikerBookingsService).toHaveBeenCalledWith(7, { upcomingOnly: true });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('rejects invalid upcoming query values', async () => {
    const res = createResponse();

    await createController()({ params: { id: '7' }, query: { upcoming: 'yes' } }, res);

    expect(getHikerBookingsService).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'upcoming must be true or false' });
  });

  it('maps BookingError to its HTTP status and message', async () => {
    getHikerBookingsService.mockRejectedValue(new BookingError(404, 'Hiker not found'));
    const res = createResponse();

    await createController()({ params: { id: '7' }, query: {} }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Hiker not found' });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('logs unexpected errors and returns 500', async () => {
    const error = new Error('database unavailable');
    getHikerBookingsService.mockRejectedValue(error);
    const res = createResponse();

    await createController()({ params: { id: '7' }, query: {} }, res);

    expect(console.error).toHaveBeenCalledWith('Hiker booking retrieval failed:', error);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Unable to retrieve hiker bookings' });
  });
});

describe('searchHikers', () => {
  it.each([
    { query: undefined, description: 'missing' },
    { query: '', description: 'empty' },
    { query: '  ', description: 'whitespace-only' },
    { query: 'a', description: 'short' },
    { query: 42, description: 'non-string' }
  ])('rejects $description queries', async ({ query }) => {
    const findAll = vi.fn();
    const { searchHikers } = createHikerController({
      User: { findAll },
      sequelize: {}
    });
    const req = { query: query === undefined ? {} : { q: query } };
    const res = createResponse();

    await searchHikers(req, res);

    expect(findAll).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Search query must contain at least 2 characters'
    });
  });

  it('searches with the trimmed query and returns plain hiker objects', async () => {
    const hiker = {
      id: 7,
      firstName: 'Anna',
      lastName: 'Rossi',
      email: 'anna@example.com',
      phone: '1234567890',
      notes: null,
      emergencyContact: null,
      isTemporary: false
    };
    const findAll = vi.fn().mockResolvedValue([{ toJSON: () => hiker }]);
    const literal = vi.fn((sql) => ({ sql }));
    const where = vi.fn((expression, condition) => ({ expression, condition }));
    const { searchHikers } = createHikerController({
      User: { findAll },
      sequelize: { literal, where }
    });
    const res = createResponse();

    await searchHikers({ query: { q: '  Ann  ' } }, res);

    const options = findAll.mock.calls[0][0];
    expect(options.where.role).toBe('HIKER');
    expect(options.where[Op.or]).toHaveLength(5);
    expect(options.where[Op.or][0].firstName[Op.like]).toBe('%Ann%');
    expect(options.where[Op.or][1].lastName[Op.like]).toBe('%Ann%');
    expect(options.where[Op.or][2].email[Op.like]).toBe('%Ann%');
    expect(options.where[Op.or][3].phone[Op.like]).toBe('%Ann%');
    expect(literal).toHaveBeenCalledWith(
      '"User"."firstName" || \' \' || "User"."lastName"'
    );
    expect(where).toHaveBeenCalledWith(
      literal.mock.results[0].value,
      { [Op.like]: '%Ann%' }
    );
    expect(options.attributes).toEqual([
      'id',
      'firstName',
      'lastName',
      'email',
      'phone',
      'notes',
      'emergencyContact',
      'isTemporary'
    ]);
    expect(options.order).toEqual([
      ['lastName', 'ASC'],
      ['firstName', 'ASC']
    ]);
    expect(options.limit).toBe(20);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith([hiker]);
  });

  it('logs search errors and returns 500', async () => {
    const error = new Error('database unavailable');
    const findAll = vi.fn().mockRejectedValue(error);
    const { searchHikers } = createHikerController({
      User: { findAll },
      sequelize: {
        literal: vi.fn((sql) => ({ sql })),
        where: vi.fn()
      }
    });
    const res = createResponse();

    await searchHikers({ query: { q: 'Ann' } }, res);

    expect(console.error).toHaveBeenCalledWith('Hiker search error:', error);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Unable to search hikers'
    });
  });
});