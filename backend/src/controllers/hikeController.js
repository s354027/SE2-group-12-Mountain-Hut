import { Op, Transaction } from 'sequelize';

// Upper bound on the declared party size, to reject obviously wrong input.
export const MAX_HIKE_PARTY_SIZE = 50;

function optionalTrimmedString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Validates the optional party information of a hike (MH-23).
 * - partySize: optional, counts everyone taking part including the
 *   registering hiker (integer between 1 and MAX_HIKE_PARTY_SIZE).
 * - members: optional, possibly partial list of the other known people in
 *   the party ({ firstName, lastName, phone? }). Since the registering hiker is already
 *   counted, at most partySize - 1 members can be listed, and partySize is
 *   required whenever members are provided.
 * Returns { error } or { partySize, members }.
 */
export function validateParty(body) {
  const rawPartySize = body.partySize ?? null;
  const rawMembers = body.members ?? [];

  let partySize = null;
  if (rawPartySize !== null) {
    if (!Number.isInteger(rawPartySize) || rawPartySize < 1) {
      return { error: 'partySize must be a positive integer' };
    }
    if (rawPartySize > MAX_HIKE_PARTY_SIZE) {
      return { error: `partySize cannot exceed ${MAX_HIKE_PARTY_SIZE}` };
    }
    partySize = rawPartySize;
  }

  if (!Array.isArray(rawMembers)) {
    return { error: 'members must be an array' };
  }

  const members = [];
  for (const member of rawMembers) {
    if (!member || typeof member !== 'object' || Array.isArray(member)) {
      return { error: 'Each party member must be an object' };
    }

    if (typeof member.firstName !== 'string' || !member.firstName.trim()) {
      return { error: 'Each party member must have a first name' };
    }

    if (typeof member.lastName !== 'string' || !member.lastName.trim()) {
      return { error: 'Each party member must have a last name' };
    }

    const { phone } = member;
    if (phone !== undefined && phone !== null && typeof phone !== 'string') {
      return { error: 'Invalid party member phone' };
    }

    members.push({
      firstName: member.firstName.trim(),
      lastName: member.lastName.trim(),
      phone: optionalTrimmedString(phone)
    });
  }

  if (members.length > 0 && partySize === null) {
    return { error: 'partySize is required when party members are provided' };
  }

  if (partySize !== null && members.length > partySize - 1) {
    return {
      error: 'Too many party members for the declared party size (the party size includes you)'
    };
  }

  return { partySize, members };
}

const MINUTE_MS = 60 * 1000;

/**
 * Minutes elapsed since the expected return time of a hike that has not been
 * closed yet (MH-25). Returned and cancelled hikes are never overdue.
 */
export function computeOverdueMinutes(hike, now = new Date()) {
  if (hike.status !== 'ONGOING') return 0;

  const expectedReturn = new Date(hike.expectedReturnTime).getTime();
  const elapsed = now.getTime() - expectedReturn;

  return elapsed > 0 ? Math.floor(elapsed / MINUTE_MS) : 0;
}

export function createHikeController({ Hike, User, HikePartyMember, HikeAlert, sequelize }) {
  // Party members listed with the hike, in the order they were entered (MH-23).
  const partyMembersInclude = {
    model: HikePartyMember,
    as: 'partyMembers',
    attributes: ['id', 'firstName', 'lastName', 'phone']
  };
  const partyMembersOrder = [{ model: HikePartyMember, as: 'partyMembers' }, 'id', 'ASC'];

  function saveMembers(hikeId, members, transaction) {
    if (members.length === 0) return null;

    return HikePartyMember.bulkCreate(
      members.map(member => ({ ...member, hikeId })),
      { transaction }
    );
  }

  // The hike in the same shape returned by GET /mine and /active.
  function findHikeWithParty(id, transaction) {
    return Hike.findByPk(id, {
      include: [partyMembersInclude],
      order: [partyMembersOrder],
      transaction
    });
  }

  /**
   * GET /api/hikes/active
   * Lists ongoing hikes (not yet returned), with the hiker's identity and
   * contacts and the party (MH-23), sorted by expected return time.
   * Staff only (MH-91/MH-122).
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
          },
          partyMembersInclude
        ],
        order: [['expectedReturnTime', 'ASC'], partyMembersOrder]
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
   * Optionally carries the party size and a partial list of the party
   * members (MH-23), saved in the same transaction.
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

    const party = validateParty(body);
    if (party.error) {
      return res.status(400).json({ error: party.error });
    }

    try {
      const result = await sequelize.transaction(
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

          if (overlappingHike) return { overlapping: true };

          const created = await Hike.create({
            hikerId: req.session.user.id,
            destination: destination.trim(),
            route: normalizedRoute,
            waypoints: waypoints.map(point => point.trim()),
            departureTime: departure,
            expectedReturnTime: expectedReturn,
            partySize: party.partySize
          }, { transaction });

          await saveMembers(created.id, party.members, transaction);
          const hike = await findHikeWithParty(created.id, transaction);

          return { overlapping: false, hike };
        }
      );

      if (result.overlapping) {
        return res.status(409).json({ error: 'You already have a hike scheduled during this time' });
      }

      return res.status(201).json(result.hike);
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
   * Lists all hikes registered by the authenticated hiker (MH-107), each
   * with its party (MH-23).
   */
  async function getMyHikes(req, res) {
    try {
      const hikes = await Hike.findAll({
        where: { hikerId: req.session.user.id },
        include: [partyMembersInclude],
        order: [['departureTime', 'DESC'], partyMembersOrder]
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

  /**
   * PUT /api/hikes/:id/party
   * Replaces the party size and the list of known party members of the
   * authenticated hiker's own hike. Party information can be provided and
   * updated until the hike starts (MH-23).
   */
  async function updateHikeParty(req, res) {
    const id = Number(req.params.id);
    const hikerId = req.session.user.id;
    const body = req.body;

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid hike id' });
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    const party = validateParty(body);
    if (party.error) {
      return res.status(400).json({ error: party.error });
    }

    try {
      // Ownership, status and "not started yet" are checked inside the same
      // transaction as the writes, so the hike cannot start, be closed or be
      // cancelled in between.
      const updated = await sequelize.transaction(
        { type: Transaction.TYPES.IMMEDIATE },
        async transaction => {
          const hike = await Hike.findOne({
            where: {
              id,
              hikerId,
              status: 'ONGOING',
              departureTime: { [Op.gt]: new Date() }
            },
            transaction
          });

          if (!hike) return null;

          await hike.update({ partySize: party.partySize }, { transaction });
          await HikePartyMember.destroy({ where: { hikeId: id }, transaction });
          await saveMembers(id, party.members, transaction);

          return findHikeWithParty(id, transaction);
        }
      );

      if (updated) {
        return res.status(200).json(updated);
      }

      const hike = await Hike.findByPk(id);

      if (!hike || hike.hikerId !== hikerId) {
        return res.status(404).json({ error: 'Hike not found' });
      }

      if (hike.status !== 'ONGOING') {
        return res.status(409).json({ error: 'Hike is already closed' });
      }

      return res.status(409).json({
        error: 'Hike has already started: party details can no longer be changed'
      });
    } catch (err) {
      if (err.name === 'SequelizeValidationError') {
        return res.status(400).json({ error: 'Invalid party data' });
      }

      console.error('Error updating hike party:', err);
      return res.status(500).json({ error: 'Failed to update party' });
    }
  }

  /**
   * GET /api/hikes/:id/emergency
   * Gathers everything the warden may need to pass on to rescue services
   * about a (possibly overdue) hike (MH-162/MH-25): the hiker's contacts,
   * notes and emergency contact, destination, route and intermediate points,
   * departure and expected return, how long the hike is overdue, the party
   * members (MH-23) and the history of overdue alerts (MH-24).
   * Warden only.
   */
  async function getHikeEmergencyDetails(req, res) {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid hike id' });
    }

    try {
      const hike = await Hike.findByPk(id, {
        include: [
          {
            model: User,
            as: 'hiker',
            attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'notes', 'emergencyContact']
          },
          partyMembersInclude,
          {
            model: HikeAlert,
            as: 'alerts',
            attributes: ['id', 'level', 'createdAt'],
            required: false
          }
        ],
        order: [
          partyMembersOrder,
          [{ model: HikeAlert, as: 'alerts' }, 'level', 'ASC']
        ]
      });

      if (!hike) {
        return res.status(404).json({ error: 'Hike not found' });
      }

      const now = new Date();
      const overdueMinutes = computeOverdueMinutes(hike, now);
      const hiker = hike.hiker;

      res.set('Cache-Control', 'no-store');

      return res.status(200).json({
        hikeId: hike.id,
        status: hike.status,
        destination: hike.destination,
        route: hike.route,
        waypoints: hike.waypoints,
        departureTime: hike.departureTime,
        expectedReturnTime: hike.expectedReturnTime,
        isOverdue: overdueMinutes > 0,
        overdueMinutes,
        generatedAt: now,
        hiker: hiker
          ? {
            id: hiker.id,
            firstName: hiker.firstName,
            lastName: hiker.lastName,
            email: hiker.email,
            phone: hiker.phone,
            notes: hiker.notes,
            emergencyContact: hiker.emergencyContact
          }
          : null,
        party: {
          partySize: hike.partySize,
          members: (hike.partyMembers ?? []).map(member => ({
            id: member.id,
            firstName: member.firstName,
            lastName: member.lastName,
            phone: member.phone
          }))
        },
        alerts: (hike.alerts ?? []).map(alert => ({
          id: alert.id,
          level: alert.level,
          createdAt: alert.createdAt
        }))
      });
    } catch (err) {
      console.error('Error fetching hike emergency details:', err);
      return res.status(500).json({ error: 'Failed to retrieve emergency details' });
    }
  }

  return { getActiveHikes, createHike, getMyHikes, closeHike, cancelHike, updateHikeParty, getHikeEmergencyDetails };
}
