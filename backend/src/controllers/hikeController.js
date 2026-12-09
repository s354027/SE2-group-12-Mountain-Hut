import { Op, Transaction } from 'sequelize';

export function createHikeController({ Hike, User, sequelize }) {
  /**
   * GET /api/hikes/active
   * Lists ongoing hikes (not yet returned), with the hiker's identity and
   * contacts, sorted by expected return time. Staff only (MH-91/MH-122).
   */
  async function getActiveHikes(req, res) {
    try {
      const hikes = await Hike.findAll({
        where: { status: 'ONGOING' },
        include: [
          {
            model: User,
            as: 'hiker',
            attributes: ['id', 'firstName', 'lastName', 'phone', 'email', 'emergencyContact']
          }
        ],
        order: [['expectedReturnTime', 'ASC']]
      });

      return res.status(200).json(hikes);
    } catch (err) {
      console.error('Error fetching active hikes:', err);
      return res.status(500).json({ error: 'Failed to retrieve active hikes' });
    }
  }

  /**
   * POST /api/hikes
   * Registers a new hike for the authenticated hiker. The departure must be
   * in the future, come after it, and not overlap another ongoing hike (MH-107).
   */
  async function createHike(req, res) {
    const body = req.body;

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    const { destination, departureTime, expectedReturnTime } = body;
    const route = body.route ?? null;
    const waypoints = body.waypoints ?? [];

    if (typeof destination !== 'string' || !destination.trim()) {
      return res.status(400).json({ error: 'destination is required' });
    }

    if (route !== undefined && route !== null && typeof route !== 'string') {
      return res.status(400).json({ error: 'Invalid route' });
    }

    const normalizedRoute = typeof route === 'string' && route.trim()
      ? route.trim()
      : null;

    if (!Array.isArray(waypoints) || waypoints.some(point => typeof point !== 'string' || !point.trim())) {
      return res.status(400).json({ error: 'waypoints must be an array of non-empty strings' });
    }

    const departure = new Date(departureTime);
    const expectedReturn = new Date(expectedReturnTime);

    if (Number.isNaN(departure.getTime())) {
      return res.status(400).json({ error: 'departureTime must be a valid date' });
    }

    if (Number.isNaN(expectedReturn.getTime())) {
      return res.status(400).json({ error: 'expectedReturnTime must be a valid date' });
    }

    if (departure.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'departureTime must be in the future' });
    }

    if (expectedReturn.getTime() <= departure.getTime()) {
      return res.status(400).json({ error: 'expectedReturnTime must be after departureTime' });
    }

    try {
      const hike = await sequelize.transaction(
        { type: Transaction.TYPES.IMMEDIATE },
        async transaction => {
          const overlappingHike = await Hike.findOne({
            where: {
              hikerId: req.session.user.id,
              status: 'ONGOING',
              departureTime: { [Op.lt]: expectedReturn },
              expectedReturnTime: { [Op.gt]: departure }
            },
            transaction
          });

          if (overlappingHike) return null;

          return Hike.create({
            hikerId: req.session.user.id,
            destination: destination.trim(),
            route: normalizedRoute,
            waypoints: waypoints.map(point => point.trim()),
            departureTime: departure,
            expectedReturnTime: expectedReturn
          }, { transaction });
        }
      );

      if (!hike) {
        return res.status(409).json({ error: 'You already have a hike scheduled during this time' });
      }

      return res.status(201).json(hike);
    } catch (err) {
      if (err.name === 'SequelizeValidationError') {
        return res.status(400).json({ error: 'Invalid hike data' });
      }

      console.error('Error creating hike:', err);
      return res.status(500).json({ error: 'Failed to register hike' });
    }
  }

  /**
   * GET /api/hikes/mine
   * Lists all hikes registered by the authenticated hiker (MH-107).
   */
  async function getMyHikes(req, res) {
    try {
      const hikes = await Hike.findAll({
        where: { hikerId: req.session.user.id },
        order: [['departureTime', 'DESC']]
      });

      return res.status(200).json(hikes);
    } catch (err) {
      console.error('Error fetching hikes:', err);
      return res.status(500).json({ error: 'Failed to retrieve hikes' });
    }
  }

  /**
   * PATCH /api/hikes/:id/close
   * Marks the authenticated hiker's own hike as safely completed. Rejected
   * if the hike belongs to another hiker, doesn't exist, or is already
   * closed (MH-108/MH-22).
   */
  async function closeHike(req, res) {
    const id = Number(req.params.id);
    const hikerId = req.session.user.id;

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid hike id' });
    }

    try {
      // Ownership, "not already closed" and the write happen in one atomic
      // query, so two concurrent close requests can't both succeed (MH-108).
      const [affectedCount] = await Hike.update(
        { status: 'RETURNED' },
        { where: { id, hikerId, status: 'ONGOING' } }
      );

      if (affectedCount > 0) {
        const hike = await Hike.findByPk(id);
        return res.status(200).json(hike);
      }

      const hike = await Hike.findByPk(id);

      if (!hike || hike.hikerId !== hikerId) {
        return res.status(404).json({ error: 'Hike not found' });
      }

      return res.status(409).json({ error: 'Hike is already closed' });
    } catch (err) {
      console.error('Error closing hike:', err);
      return res.status(500).json({ error: 'Failed to close hike' });
    }
  }

  /**
   * PATCH /api/hikes/:id/cancel
   * Cancels the authenticated hiker's own hike, only while it has not started
   * yet (departure time in the future). A cancelled hike disappears from the
   * staff monitoring list and no longer blocks overlapping registrations
   * (MH-156).
   */
  async function cancelHike(req, res) {
    const id = Number(req.params.id);
    const hikerId = req.session.user.id;

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid hike id' });
    }

    try {
      // Ownership, status and "not started yet" are checked in the same
      // atomic update, so a concurrent close or cancel cannot slip in between.
      const [affectedCount] = await Hike.update(
        { status: 'CANCELLED' },
        {
          where: {
            id,
            hikerId,
            status: 'ONGOING',
            departureTime: { [Op.gt]: new Date() }
          }
        }
      );

      const hike = await Hike.findByPk(id);

      if (affectedCount > 0) {
        return res.status(200).json(hike);
      }

      if (!hike || hike.hikerId !== hikerId) {
        return res.status(404).json({ error: 'Hike not found' });
      }

      if (hike.status !== 'ONGOING') {
        return res.status(409).json({ error: 'Hike is already closed' });
      }

      return res.status(409).json({
        error: 'Hike has already started: confirm your safe arrival instead'
      });
    } catch (err) {
      console.error('Error cancelling hike:', err);
      return res.status(500).json({ error: 'Failed to cancel hike' });
    }
  }

  return { getActiveHikes, createHike, getMyHikes, closeHike, cancelHike };
}
