// MH-115 (MH-11 View meal details): integration tests for
// GET /api/public/meal-details against a real database - public access,
// closed slots, and slots without a menu.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrowser } from '../helpers/apiBrowser.js';

const tmpDir = mkdtempSync(join(tmpdir(), 'mh-public-meal-details-'));
process.env.DB_PATH = join(tmpDir, 'test.sqlite');

const { default: app } = await import('../../src/app.js');
const { sequelize, models } = await import('../../src/db/index.js');

const DATE = '2030-07-01';
const OTHER_DATE = '2030-07-02';

let server;
let baseUrl;
let anonymous;
let manager;

beforeAll(async () => {
  await sequelize.sync({ force: true });

  manager = await models.User.create({
    firstName: 'M', lastName: 'G', email: 'manager.mealdetails@test.it',
    role: 'EMPLOYEE', passwordHash: 'irrelevant-for-this-test'
  });

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  anonymous = createBrowser(baseUrl);
  await models.Menu.destroy({ where: {} });
  await models.Slot.destroy({ where: {} });
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
  await sequelize.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

function createSlot(overrides = {}) {
  return models.Slot.create({
    date: DATE,
    startTime: '12:00',
    duration: 90,
    meal: 'LUNCH',
    totalCapacity: 10,
    status: 'OPEN',
    ...overrides
  });
}

function createMenu(slotId, overrides = {}) {
  return models.Menu.create({
    slotId,
    managerId: manager.id,
    description: 'Pasta, main course and dessert',
    price: 25,
    ...overrides
  });
}

describe('GET /api/public/meal-details - access and validation', () => {
  it('is reachable without authentication', async () => {
    await createSlot();

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
  });

  it('rejects a request with no date', async () => {
    const response = await anonymous('GET', '/api/public/meal-details');

    expect(response.status).toBe(400);
  });

  it('rejects a request with an invalid date', async () => {
    const response = await anonymous('GET', '/api/public/meal-details?date=not-a-date');

    expect(response.status).toBe(400);
  });
});

describe('GET /api/public/meal-details - open slots and menus', () => {
  it('returns an open slot with its menu, exposing only public fields', async () => {
    const slot = await createSlot({ startTime: '12:00', duration: 90, meal: 'LUNCH' });
    await createMenu(slot.id, { description: 'Pasta, main course and dessert', price: 25 });

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toEqual([
      {
        date: DATE,
        startTime: '12:00',
        duration: 90,
        meal: 'LUNCH',
        menus: [{ description: 'Pasta, main course and dessert', price: 25 }]
      }
    ]);
  });

  it('includes an open slot that has no menu at all, with an empty menu list', async () => {
    await createSlot();

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
    expect(response.data[0].menus).toEqual([]);
  });

  it('orders multiple open slots on the same date by start time', async () => {
    await createSlot({ startTime: '19:00', meal: 'DINNER' });
    await createSlot({ startTime: '12:00', meal: 'LUNCH' });

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data.map((slot) => slot.startTime)).toEqual(['12:00', '19:00']);
  });

  it('only returns slots for the requested date', async () => {
    await createSlot({ date: DATE });
    await createSlot({ date: OTHER_DATE });

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
    expect(response.data[0].date).toBe(DATE);
  });
});

describe('GET /api/public/meal-details - closed slots', () => {
  it('excludes a slot that has been closed', async () => {
    await createSlot({ status: 'CLOSED' });

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it('excludes an archived slot, even if it still has a menu', async () => {
    const archivedSlot = await createSlot({ status: 'ARCHIVED' });
    await createMenu(archivedSlot.id);

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toEqual([]);
  });

  it('returns only the open slot when an open and a closed slot share the date', async () => {
    await createSlot({ startTime: '12:00', status: 'OPEN' });
    await createSlot({ startTime: '19:00', status: 'CLOSED' });

    const response = await anonymous('GET', `/api/public/meal-details?date=${DATE}`);

    expect(response.status).toBe(200);
    expect(response.data).toHaveLength(1);
    expect(response.data[0].startTime).toBe('12:00');
  });
});
