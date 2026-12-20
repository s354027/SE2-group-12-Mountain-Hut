// MH-210: hikeAlertController.js (MH-196 "Identify overdue hikers") had no
// tests at all, even though its routes are wired in app.js. The factory
// takes plain model objects, so they can be mocked directly without
// vi.mock().
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHikeAlertController } from '../../src/controllers/hikeAlertController.js';
import { createMockResponse } from '../helpers/controllerResponse.js';

function response() {
  return createMockResponse(['set', 'end']);
}

function request({ params = {}, session = { user: { id: 1 } } } = {}) {
  return { params, session };
}

function hikeAlertFixture(overrides = {}) {
  return {
    id: 1,
    level: 3,
    createdAt: new Date('2030-01-01T10:00:00Z'),
    hike: {
      id: 10,
      destination: 'Rifugio Test',
      expectedReturnTime: new Date('2030-01-01T09:00:00Z'),
      status: 'ONGOING',
      hiker: { id: 5, firstName: 'Ada', lastName: 'Lovelace' },
    },
    ...overrides,
  };
}

describe('hikeAlertController (MH-196)', () => {
  let HikeAlert;
  let controller;

  beforeEach(() => {
    HikeAlert = { findAll: vi.fn() };
    controller = createHikeAlertController({ HikeAlert, Hike: {}, User: {} });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  describe('getHikeAlerts', () => {
    it('returns an OVERDUE notification for an ongoing hike alert', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();

      await controller.getHikeAlerts(request(), res);

      expect(res.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([
        expect.objectContaining({
          id: 'overdue-1',
          type: 'OVERDUE',
          level: 3,
          hikeId: 10,
          hiker: hikeAlertFixture().hike.hiker,
        }),
      ]);
    });

    it('collapses multiple alerts of a returned hike into a single RETURNED notification', async () => {
      const returnedHike = { ...hikeAlertFixture().hike, status: 'RETURNED' };
      HikeAlert.findAll.mockResolvedValue([
        hikeAlertFixture({ id: 1, hike: returnedHike }),
        hikeAlertFixture({ id: 2, hike: returnedHike }),
      ]);
      const res = response();

      await controller.getHikeAlerts(request(), res);

      expect(res.json).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'returned-10', type: 'RETURNED', level: null, createdAt: null }),
      ]);
    });

    it('filters out notifications already dismissed in the current session', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();
      const session = { user: { id: 1 }, hikeAlertDismissals: { userId: 1, ids: ['overdue-1'] } };

      await controller.getHikeAlerts(request({ session }), res);

      expect(res.json).toHaveBeenCalledWith([]);
    });

    it('ignores dismissals stored for a different staff member', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();
      const session = { user: { id: 1 }, hikeAlertDismissals: { userId: 99, ids: ['overdue-1'] } };

      await controller.getHikeAlerts(request({ session }), res);

      expect(res.json).toHaveBeenCalledWith([expect.objectContaining({ id: 'overdue-1' })]);
    });

    it('returns 500 when the lookup fails', async () => {
      HikeAlert.findAll.mockRejectedValue(new Error('db unavailable'));
      const res = response();

      await controller.getHikeAlerts(request(), res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: 'Failed to retrieve hike alerts' });
    });

    it('ignores an alert whose hike is neither ongoing nor returned', async () => {
      // Defensive: the query already filters to ONGOING/RETURNED, but a
      // stale or concurrently-cancelled hike should still be skipped.
      HikeAlert.findAll.mockResolvedValue([
        hikeAlertFixture({ hike: { ...hikeAlertFixture().hike, status: 'CANCELLED' } }),
      ]);
      const res = response();

      await controller.getHikeAlerts(request(), res);

      expect(res.json).toHaveBeenCalledWith([]);
    });
  });

  describe('acknowledgeHikeAlert', () => {
    it.each(['bogus', 'overdue-', 'overdue-0', 'returned--1', 'other-1', 'overdue-99999999999999999999'])(
      'rejects an invalid notification id (%s)',
      async (id) => {
        const res = response();

        await controller.acknowledgeHikeAlert(request({ params: { id } }), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: 'Invalid notification id' });
        expect(HikeAlert.findAll).not.toHaveBeenCalled();
      },
    );

    it('returns 404 when the overdue notification does not exist', async () => {
      HikeAlert.findAll.mockResolvedValue([]);
      const res = response();

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-1' } }), res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: 'Notification not found' });
    });

    it('dismisses an overdue notification for the current session', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();
      const session = { user: { id: 1 } };

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-1' }, session }), res);

      expect(HikeAlert.findAll.mock.calls[0][0].where).toEqual({ id: 1 });
      expect(session.hikeAlertDismissals).toEqual({ userId: 1, ids: ['overdue-1'] });
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.end).toHaveBeenCalled();
    });

    it('dismisses a returned notification by hike id', async () => {
      const returnedHike = { ...hikeAlertFixture().hike, status: 'RETURNED' };
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture({ hike: returnedHike })]);
      const res = response();
      const session = { user: { id: 1 } };

      await controller.acknowledgeHikeAlert(request({ params: { id: 'returned-10' }, session }), res);

      expect(HikeAlert.findAll.mock.calls[0][0].where).toEqual({ hikeId: 10 });
      expect(session.hikeAlertDismissals).toEqual({ userId: 1, ids: ['returned-10'] });
    });

    it('accumulates dismissals already stored for the same staff member', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture({ id: 2 })]);
      const res = response();
      const session = { user: { id: 1 }, hikeAlertDismissals: { userId: 1, ids: ['overdue-1'] } };

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-2' }, session }), res);

      expect(session.hikeAlertDismissals.ids).toEqual(['overdue-1', 'overdue-2']);
    });

    it('discards dismissals stored for a different staff member before adding the new one', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();
      const session = { user: { id: 1 }, hikeAlertDismissals: { userId: 99, ids: ['overdue-5'] } };

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-1' }, session }), res);

      expect(session.hikeAlertDismissals).toEqual({ userId: 1, ids: ['overdue-1'] });
    });

    it('is idempotent when the same notification is acknowledged twice', async () => {
      HikeAlert.findAll.mockResolvedValue([hikeAlertFixture()]);
      const res = response();
      const session = { user: { id: 1 }, hikeAlertDismissals: { userId: 1, ids: ['overdue-1'] } };

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-1' }, session }), res);

      expect(session.hikeAlertDismissals.ids).toEqual(['overdue-1']);
      expect(res.status).toHaveBeenCalledWith(204);
    });

    it('returns 500 when the lookup fails', async () => {
      HikeAlert.findAll.mockRejectedValue(new Error('db unavailable'));
      const res = response();

      await controller.acknowledgeHikeAlert(request({ params: { id: 'overdue-1' } }), res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: 'Failed to acknowledge hike alert' });
    });
  });
});
