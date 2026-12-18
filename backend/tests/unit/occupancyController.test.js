// MH-210: the happy and 400 paths of getSlotOccupancy are already exercised
// by tests/integration/occupancy.api.test.js; only its 500 branch was
// uncovered.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSlotOccupancy: getSlotOccupancyService } = vi.hoisted(() => ({
  getSlotOccupancy: vi.fn(),
}));
vi.mock('../../src/services/occupancyService.js', () => ({
  getSlotOccupancy: getSlotOccupancyService,
}));

import { getSlotOccupancy } from '../../src/controllers/occupancyController.js';
import { createMockResponse } from '../helpers/controllerResponse.js';

function request(from = '2030-01-01', to = '2030-01-02') {
  return { query: { from, to } };
}

describe('getSlotOccupancy controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns 500 without exposing internal details when the service throws', async () => {
    getSlotOccupancyService.mockRejectedValue(new Error('database unavailable'));
    const res = createMockResponse();

    await getSlotOccupancy(request(), res);

    expect(console.error).toHaveBeenCalledWith(
      'Error retrieving slot occupancy:',
      expect.any(Error),
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to retrieve slot occupancy' });
  });
});
