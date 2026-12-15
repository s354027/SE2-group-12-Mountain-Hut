// Integration tests for MH-25 "Access emergency details":
// the warden retrieves an (overdue) hike's route, timing, party and
// emergency information, so that it can be passed on to rescue services.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBrowser, expectRoleRestricted, login } from '../helpers/apiBrowser.js';
import { startTestApp } from '../helpers/testApp.js';

const PASSWORD = 'hike-emergency-integration-password';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const USERS = {
  hiker: {
    firstName: 'Mario',
    lastName: 'Rossi',
    email: 'emergency-hiker@test.it',
    phone: '+39 333 1234567',
    notes: 'registered mountain guide',
    emergencyContact: 'Lucia Rossi +39 333 7654321',
    role: 'HIKER'
  },
  otherHiker: {
    firstName: 'Giulia',
    lastName: 'Neri',
    email: 'emergency-other-hiker@test.it',
    role: 'HIKER'
  },
  employee: {
    firstName: 'Employee',
    lastName: 'One',
    email: 'emergency-employee@test.it',
    role: 'EMPLOYEE'
  },
  warden: {
    firstName: 'Warden',
    lastName: 'One',
    email: 'emergency-warden@test.it',
    role: 'WARDEN'
  }
};

let testApp;
let models;
let baseUrl;
let users;

beforeAll(async () => {
  testApp = await startTestApp('mh-hike-emergency-');
  ({ models, baseUrl } = testApp);
  const passwordHash = await testApp.hashPassword(PASSWORD);
  users = {};

  for (const [key, data] of Object.entries(USERS)) {
    users[key] = await models.User.create({ ...data, passwordHash });
  }
});

beforeEach(async () => {
  await models.HikeAlert.destroy({ where: {} });
  await models.HikePartyMember.destroy({ where: {} });
  await models.Hike.destroy({ where: {} });
});

afterAll(async () => {
  if (testApp) await testApp.stop();
});

function loginAs(key) {
  return login(baseUrl, users[key].email, PASSWORD);
}

function emergencyPath(id) {
  return `/api/hikes/${id}/emergency`;
}

async function getEmergencyAsWarden(id) {
  const browser = await loginAs('warden');
  return browser('GET', emergencyPath(id));
}

// Creates a hike directly in the database with times relative to now, so that
// overdue situations can be reproduced without waiting.
async function seedHike({
  hikerKey = 'hiker',
  departureMinutes = -8 * 60,
  returnMinutes = -3 * 60,
  members = [],
  alertLevels = [],
  ...fields
} = {}) {
  const now = Date.now();
  const hike = await models.Hike.create({
    hikerId: users[hikerKey].id,
    destination: 'Punta Gastaldi',
    route: 'via the Chiaretto lake',
    waypoints: ['Viso Mozzo', 'Colle del Viso'],
    partySize: 3,
    status: 'ONGOING',
    departureTime: new Date(now + departureMinutes * MINUTE),
    expectedReturnTime: new Date(now + returnMinutes * MINUTE),
    ...fields
  });

  for (const member of members) {
    await models.HikePartyMember.create({ hikeId: hike.id, ...member });
  }

  for (const level of alertLevels) {
    await models.HikeAlert.create({ hikeId: hike.id, level });
  }

  return hike;
}

// apiBrowser does not expose response headers: log in and call the endpoint
// with plain fetch to inspect them.
async function fetchRawAsWarden(path) {
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: USERS.warden.email, password: PASSWORD })
  });
  expect(loginResponse.status).toBe(200);
  const cookie = loginResponse.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');

  return fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie } });
}

const MEMBERS = [
  { firstName: 'Anna', lastName: 'Bianchi', phone: '+39 340 1111111' },
  { firstName: 'Luca', lastName: 'Verdi', phone: null }
];

describe('GET /api/hikes/:id/emergency - access control (MH-25)', () => {
  it('rejects unauthenticated users with 401 and hikers with 403', async () => {
    const hike = await seedHike();
    const hikerBrowser = await loginAs('hiker');

    await expectRoleRestricted({
      baseUrl,
      deniedBrowser: hikerBrowser,
      method: 'GET',
      path: emergencyPath(hike.id)
    });
  });

  it('denies the owner of the hike too', async () => {
    const hike = await seedHike();
    const ownerBrowser = await loginAs('hiker');

    const response = await ownerBrowser('GET', emergencyPath(hike.id));

    expect(response.status).toBe(403);
    expect(response.data).toEqual({ error: 'Forbidden: Insufficient permissions' });
  });

  it('denies employees: emergency details are reserved to the warden', async () => {
    const hike = await seedHike();
    const employeeBrowser = await loginAs('employee');

    const response = await employeeBrowser('GET', emergencyPath(hike.id));

    expect(response.status).toBe(403);
    expect(response.data).toEqual({ error: 'Forbidden: Insufficient permissions' });
  });

  it('allows the warden', async () => {
    const hike = await seedHike();

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.status).toBe(200);
    expect(response.data.hikeId).toBe(hike.id);
  });

  it('rejects anonymous requests even for a non-existing hike', async () => {
    const anonymous = createBrowser(baseUrl);

    const response = await anonymous('GET', emergencyPath(9999));

    expect(response.status).toBe(401);
  });
});

describe('GET /api/hikes/:id/emergency - overdue hike (MH-25)', () => {
  it('returns route, timing and overdue information', async () => {
    const before = Date.now();
    const hike = await seedHike({ members: MEMBERS, alertLevels: [2, 3] });

    const response = await getEmergencyAsWarden(hike.id);
    const after = Date.now();

    expect(response.status).toBe(200);
    const body = response.data;
    expect(body).toMatchObject({
      hikeId: hike.id,
      status: 'ONGOING',
      destination: 'Punta Gastaldi',
      route: 'via the Chiaretto lake',
      waypoints: ['Viso Mozzo', 'Colle del Viso'],
      departureTime: hike.departureTime.toISOString(),
      expectedReturnTime: hike.expectedReturnTime.toISOString(),
      isOverdue: true
    });
    expect(body.overdueMinutes).toBeGreaterThanOrEqual(179);
    expect(body.overdueMinutes).toBeLessThanOrEqual(181);

    const generatedAt = new Date(body.generatedAt).getTime();
    expect(generatedAt).toBeGreaterThanOrEqual(before);
    expect(generatedAt).toBeLessThanOrEqual(after);
  });

  it("returns the hiker's contacts, notes and emergency contact only", async () => {
    const hike = await seedHike();

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.data.hiker).toEqual({
      id: users.hiker.id,
      firstName: 'Mario',
      lastName: 'Rossi',
      email: 'emergency-hiker@test.it',
      phone: '+39 333 1234567',
      notes: 'registered mountain guide',
      emergencyContact: 'Lucia Rossi +39 333 7654321'
    });
    expect(response.data.hiker).not.toHaveProperty('passwordHash');
    expect(response.data.hiker).not.toHaveProperty('role');
  });

  it('returns the party size and members in the order they were entered', async () => {
    const hike = await seedHike({ members: MEMBERS });

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.data.party).toEqual({
      partySize: 3,
      members: MEMBERS.map(member => ({ id: expect.any(Number), ...member }))
    });
    const ids = response.data.party.members.map(member => member.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });

  it('returns the alert history sorted by level, with no extra fields', async () => {
    const hike = await seedHike({ alertLevels: [4, 2, 3] });

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.data.alerts.map(alert => alert.level)).toEqual([2, 3, 4]);
    for (const alert of response.data.alerts) {
      expect(Object.keys(alert).sort()).toEqual(['createdAt', 'id', 'level']);
      expect(Number.isNaN(new Date(alert.createdAt).getTime())).toBe(false);
    }
  });

  it('forbids caching of the emergency details', async () => {
    const hike = await seedHike();

    const response = await fetchRawAsWarden(emergencyPath(hike.id));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns the data a hiker registered through the API', async () => {
    const hikerBrowser = await loginAs('hiker');
    const now = Date.now();
    const created = await hikerBrowser('POST', '/api/hikes', {
      destination: 'Monte Viso',
      route: 'via the Sella hut',
      waypoints: ['Lago Grande di Viso'],
      departureTime: new Date(now + 2 * HOUR).toISOString(),
      expectedReturnTime: new Date(now + 9 * HOUR).toISOString(),
      partySize: 4,
      members: MEMBERS
    });
    expect(created.status).toBe(201);

    const response = await getEmergencyAsWarden(created.data.id);

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      hikeId: created.data.id,
      status: 'ONGOING',
      destination: 'Monte Viso',
      route: 'via the Sella hut',
      waypoints: ['Lago Grande di Viso'],
      departureTime: created.data.departureTime,
      expectedReturnTime: created.data.expectedReturnTime,
      isOverdue: false,
      overdueMinutes: 0,
      hiker: { id: users.hiker.id, emergencyContact: 'Lucia Rossi +39 333 7654321' },
      party: {
        partySize: 4,
        members: MEMBERS.map(member => ({ id: expect.any(Number), ...member }))
      },
      alerts: []
    });
  });
});

describe('GET /api/hikes/:id/emergency - edge cases (MH-25)', () => {
  it('reports a hike that is not overdue yet', async () => {
    const hike = await seedHike({ departureMinutes: -60, returnMinutes: 120 });

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.status).toBe(200);
    expect(response.data.isOverdue).toBe(false);
    expect(response.data.overdueMinutes).toBe(0);
    expect(response.data.alerts).toEqual([]);
  });

  it('keeps the details available after the hiker confirms safe arrival (MH-22)', async () => {
    const hike = await seedHike({ alertLevels: [2, 3] });
    const hikerBrowser = await loginAs('hiker');

    const closed = await hikerBrowser('PATCH', `/api/hikes/${hike.id}/close`);
    expect(closed.status).toBe(200);

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.status).toBe(200);
    expect(response.data.status).toBe('RETURNED');
    expect(response.data.isOverdue).toBe(false);
    expect(response.data.overdueMinutes).toBe(0);
    expect(response.data.alerts.map(alert => alert.level)).toEqual([2, 3]);
  });

  it('never reports a cancelled hike as overdue', async () => {
    const hike = await seedHike({ status: 'CANCELLED' });

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.status).toBe(200);
    expect(response.data.status).toBe('CANCELLED');
    expect(response.data.isOverdue).toBe(false);
    expect(response.data.overdueMinutes).toBe(0);
  });

  it('returns null optional information and empty lists', async () => {
    const hike = await seedHike({
      hikerKey: 'otherHiker',
      route: null,
      waypoints: [],
      partySize: null
    });

    const response = await getEmergencyAsWarden(hike.id);

    expect(response.status).toBe(200);
    expect(response.data).toMatchObject({
      route: null,
      waypoints: [],
      hiker: {
        id: users.otherHiker.id,
        firstName: 'Giulia',
        lastName: 'Neri',
        email: 'emergency-other-hiker@test.it',
        phone: null,
        notes: null,
        emergencyContact: null
      },
      party: { partySize: null, members: [] },
      alerts: []
    });
  });

  it('does not mix members and alerts of other hikes', async () => {
    const target = await seedHike({
      members: [MEMBERS[0]],
      alertLevels: [2]
    });
    await seedHike({
      hikerKey: 'otherHiker',
      destination: 'Monte Granero',
      members: [{ firstName: 'Paolo', lastName: 'Gialli', phone: null }],
      alertLevels: [2, 3, 4]
    });

    const response = await getEmergencyAsWarden(target.id);

    expect(response.data.destination).toBe('Punta Gastaldi');
    expect(response.data.hiker.id).toBe(users.hiker.id);
    expect(response.data.party.members).toEqual([{ id: expect.any(Number), ...MEMBERS[0] }]);
    expect(response.data.alerts.map(alert => alert.level)).toEqual([2]);
  });

  it('returns 404 for a hike that does not exist', async () => {
    const response = await getEmergencyAsWarden(9999);

    expect(response.status).toBe(404);
    expect(response.data).toEqual({ error: 'Hike not found' });
  });

  it.each(['abc', '0', '-1', '1.5'])('returns 400 for the invalid hike id %s', async id => {
    const response = await getEmergencyAsWarden(id);

    expect(response.status).toBe(400);
    expect(response.data).toEqual({ error: 'Invalid hike id' });
  });
});
