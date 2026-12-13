
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { login } from '../helpers/apiBrowser.js';
import { startTestApp } from '../helpers/testApp.js';

const PASSWORD = 'hike-party-integration-password';
const HOUR = 60 * 60 * 1000;

const MEMBERS = [
  { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1234567' },
  { firstName: 'Luca', lastName: 'Bianchi', phone: null }
];

let testApp;
let models;
let baseUrl;
let users;

beforeAll(async () => {
  testApp = await startTestApp('mh-hike-party-');
  ({ models, baseUrl } = testApp);
  const passwordHash = await testApp.hashPassword(PASSWORD);
  users = {};

  for (const [key, role] of [
    ['hiker', 'HIKER'],
    ['otherHiker', 'HIKER'],
    ['employee', 'EMPLOYEE'],
    ['warden', 'WARDEN']
  ]) {
    users[key] = await models.User.create({
      firstName: key,
      lastName: 'Test',
      email: `party-${key.toLowerCase()}@test.it`,
      role,
      passwordHash
    });
  }
});

beforeEach(async () => {
  await models.HikePartyMember.destroy({ where: {} });
  await models.Hike.destroy({ where: {} });
});

afterAll(async () => {
  if (testApp) await testApp.stop();
});

function loginAs(key) {
  return login(baseUrl, users[key].email, PASSWORD);
}

function hikeBody(overrides = {}) {
  const now = Date.now();
  return {
    destination: 'Rifugio Gastaldi',
    departureTime: new Date(now + 2 * HOUR).toISOString(),
    expectedReturnTime: new Date(now + 6 * HOUR).toISOString(),
    ...overrides
  };
}

function expectParty(hike, partySize, members) {
  expect(hike.partySize).toBe(partySize);
  expect(hike.partyMembers).toEqual(members.map(member => ({
    id: expect.any(Number),
    ...member
  })));
}

async function registerHike(browser, overrides = {}) {
  const response = await browser('POST', '/api/hikes', hikeBody(overrides));
  expect(response.status).toBe(201);
  return response.data;
}

// Register both variants through HTTP, not directly through the database.
// This also verifies that another hiker's party remains separate.
async function registerBothVariants() {
  const hikerBrowser = await loginAs('hiker');
  const otherBrowser = await loginAs('otherHiker');
  const withParty = await registerHike(hikerBrowser, {
    partySize: 4,
    members: MEMBERS
  });
  const withoutParty = await registerHike(otherBrowser, {
    destination: 'Monte Viso'
  });
  return { hikerBrowser, otherBrowser, withParty, withoutParty };
}

describe('POST /api/hikes - party registration (MH-192)', () => {
  it('creates a hike without party information', async () => {
    const browser = await loginAs('hiker');
    const created = await registerHike(browser);

    expectParty(created, null, []);
    const persisted = await models.Hike.findByPk(created.id);
    expect(persisted).not.toBeNull();
    expect(persisted.partySize).toBeNull();
    expect(await models.HikePartyMember.count()).toBe(0);
  });

  it.each([1, 4])('creates a hike with party size %i but no known members', async partySize => {
    const browser = await loginAs('hiker');
    const created = await registerHike(browser, { partySize });

    expectParty(created, partySize, []);
    const persisted = await models.Hike.findByPk(created.id);
    expect(persisted).not.toBeNull();
    expect(persisted.partySize).toBe(partySize);
    expect(await models.HikePartyMember.count()).toBe(0);
  });

  it('creates a hike with a partial party and persists its members in order', async () => {
    const browser = await loginAs('hiker');
    const created = await registerHike(browser, {
      partySize: 4,
      members: [
        { firstName: ' Anna ', lastName: ' Rossi ', phone: ' +39 333 1234567 ' },
        { firstName: 'Luca', lastName: 'Bianchi' }
      ]
    });

    expectParty(created, 4, MEMBERS);
    const persisted = await models.Hike.findByPk(created.id);
    expect(persisted).not.toBeNull();
    expect(persisted.partySize).toBe(4);
    expect(persisted.hikerId).toBe(users.hiker.id);

    const persistedMembers = await models.HikePartyMember.findAll({
      order: [['id', 'ASC']]
    });
    expect(persistedMembers.map(member => ({
      id: member.id,
      hikeId: member.hikeId,
      firstName: member.firstName,
      lastName: member.lastName,
      phone: member.phone
    }))).toEqual(created.partyMembers.map(member => ({
      ...member,
      hikeId: created.id
    })));
  });

  it.each([
    ['members without party size', { members: MEMBERS }],
    ['too many members', { partySize: 2, members: MEMBERS }]
  ])('rejects %s without persisting a hike or members', async (_label, party) => {
    const browser = await loginAs('hiker');
    const response = await browser('POST', '/api/hikes', hikeBody(party));

    expect(response.status).toBe(400);
    expect(await models.Hike.count()).toBe(0);
    expect(await models.HikePartyMember.count()).toBe(0);
  });
});

describe('GET /api/hikes/mine - party information (MH-192)', () => {
  it('returns party details only for the authenticated hiker’s own hikes', async () => {
    const { hikerBrowser, otherBrowser, withParty, withoutParty } = await registerBothVariants();

    const mine = await hikerBrowser('GET', '/api/hikes/mine');
    expect(mine.status).toBe(200);
    expect(mine.data.map(hike => hike.id)).toEqual([withParty.id]);
    expectParty(mine.data[0], 4, MEMBERS);
    expect(mine.data[0].partyMembers).toEqual(withParty.partyMembers);

    const otherMine = await otherBrowser('GET', '/api/hikes/mine');
    expect(otherMine.status).toBe(200);
    expect(otherMine.data.map(hike => hike.id)).toEqual([withoutParty.id]);
    expectParty(otherMine.data[0], null, []);
  });
});

describe('GET /api/hikes/active - party information (MH-192)', () => {
  it.each(['employee', 'warden'])('returns both hike variants and their party information to the %s', async role => {
    const { withParty, withoutParty } = await registerBothVariants();
    const staffBrowser = await loginAs(role);

    const active = await staffBrowser('GET', '/api/hikes/active');
    expect(active.status).toBe(200);
    expect(active.data).toHaveLength(2);

    const partyHike = active.data.find(hike => hike.id === withParty.id);
    const soloHike = active.data.find(hike => hike.id === withoutParty.id);
    expect(partyHike).toBeDefined();
    expect(soloHike).toBeDefined();
    expectParty(partyHike, 4, MEMBERS);
    expect(partyHike.partyMembers).toEqual(withParty.partyMembers);
    expectParty(soloHike, null, []);
    expect(partyHike.hiker.id).toBe(users.hiker.id);
    expect(soloHike.hiker.id).toBe(users.otherHiker.id);
  });
});
