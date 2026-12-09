// MH-100 (MH-09 Repeat a weekly schedule): integration tests for
// POST /api/slots/copy-week against a real database - copy, tables,
// rollback, existing bookings, and permissions.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrowser as createApiBrowser, login as loginWithPassword } from '../helpers/apiBrowser.js';

const tmpDir = mkdtempSync(join(tmpdir(), 'mh-schedule-copy-'));
process.env.DB_PATH = join(tmpDir, 'test.sqlite');

const { default: app } = await import('../../src/app.js');
const { sequelize, models } = await import('../../src/db/index.js');
const { hashPassword } = await import('../../src/services/authService.js');

const PASSWORD = 'test-password-123';

// A Monday, far enough in the future that "target week in the past" never trips.
const SOURCE_WEEK = '2030-07-01';
const TARGET_WEEK = '2030-07-08';
const OTHER_TARGET_WEEK = '2030-07-15';

let server;
let baseUrl;
let employee;
let warden;
let hiker;
let hikerUser;

beforeAll(async () => {
  await sequelize.sync({ force: true });

  const passwordHash = await hashPassword(PASSWORD);
  await models.User.create({ firstName: 'E', lastName: 'M', email: 'employee.copy@test.it', role: 'EMPLOYEE', passwordHash });
  await models.User.create({ firstName: 'W', lastName: 'D', email: 'warden.copy@test.it', role: 'WARDEN', passwordHash });
  hikerUser = await models.User.create({ firstName: 'H', lastName: 'K', email: 'hiker.copy@test.it', role: 'HIKER', passwordHash });

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  employee = await login('employee.copy@test.it');
  warden = await login('warden.copy@test.it');
  hiker = await login('hiker.copy@test.it');
});

beforeEach(async () => {
  await models.Menu.destroy({ where: {} });
  await models.Booking.destroy({ where: {} });
  await models.Slot.destroy({ where: {} });
  await models.DiningTable.destroy({ where: {} });
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
  await sequelize.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

async function login(email) {
  return loginWithPassword(baseUrl, email, PASSWORD);
}

function createSlotOn(date, overrides = {}) {
  return models.Slot.create({
    date,
    startTime: '12:00',
    duration: 60,
    meal: 'LUNCH',
    totalCapacity: 10,
    ...overrides
  });
}

function createSourceWeekSlot(overrides = {}) {
  return createSlotOn(SOURCE_WEEK, { status: 'OPEN', ...overrides });
}

function copyBody(targetWeekStarts, sourceWeekStart = SOURCE_WEEK) {
  return { sourceWeekStart, targetWeekStarts };
}

describe('POST /api/slots/copy-week - permissions', () => {
  it('rejects an unauthenticated request', async () => {
    await createSourceWeekSlot();
    const anonymous = createApiBrowser(baseUrl);

    const response = await anonymous('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(401);
  });

  it('rejects a HIKER', async () => {
    await createSourceWeekSlot();

    const response = await hiker('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(403);
  });

  it('rejects a WARDEN (only EMPLOYEE can copy a schedule)', async () => {
    await createSourceWeekSlot();

    const response = await warden('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(403);
  });

  it('allows an EMPLOYEE', async () => {
    await createSourceWeekSlot();

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
  });
});

describe('POST /api/slots/copy-week - copy', () => {
  it('copies the source week slots onto the target week, offset by the same number of days', async () => {
    await createSourceWeekSlot({ startTime: '12:00', duration: 90, meal: 'LUNCH', totalCapacity: 8 });
    await createSourceWeekSlot({ date: '2030-07-03', startTime: '19:00', duration: 120, meal: 'DINNER', totalCapacity: 12 });

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
    expect(response.data.sourceWeekStart).toBe(SOURCE_WEEK);
    expect(response.data.weeks).toEqual([
      expect.objectContaining({ weekStart: TARGET_WEEK, replacedSlots: 0 })
    ]);

    const copiedSlots = await models.Slot.findAll({ where: { date: ['2030-07-08', '2030-07-10'] }, order: [['date', 'ASC']] });
    expect(copiedSlots).toHaveLength(2);
    expect(copiedSlots[0]).toMatchObject({ date: '2030-07-08', startTime: '12:00', duration: 90, meal: 'LUNCH', totalCapacity: 8 });
    expect(copiedSlots[1]).toMatchObject({ date: '2030-07-10', startTime: '19:00', duration: 120, meal: 'DINNER', totalCapacity: 12 });
  });

  it('copies the source week onto multiple target weeks in one request', async () => {
    await createSourceWeekSlot();

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK, OTHER_TARGET_WEEK]));

    expect(response.status).toBe(201);
    expect(response.data.weeks.map((w) => w.weekStart)).toEqual([TARGET_WEEK, OTHER_TARGET_WEEK]);

    const targetSlots = await models.Slot.count({ where: { date: TARGET_WEEK } });
    const otherTargetSlots = await models.Slot.count({ where: { date: OTHER_TARGET_WEEK } });
    expect(targetSlots).toBe(1);
    expect(otherTargetSlots).toBe(1);
  });
});

describe('POST /api/slots/copy-week - tables', () => {
  it('copies the tables assigned to each source slot onto its copy', async () => {
    const tableA = await models.DiningTable.create({ tableNumber: 1, seats: 4 });
    const tableB = await models.DiningTable.create({ tableNumber: 2, seats: 6 });
    const sourceSlot = await createSourceWeekSlot();
    await sourceSlot.setTables([tableA, tableB]);

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
    const [createdSlot] = response.data.weeks[0].createdSlots;
    expect(createdSlot.tableIds.sort()).toEqual([tableA.id, tableB.id].sort());

    const copiedSlot = await models.Slot.findOne({
      where: { date: TARGET_WEEK },
      include: [{ model: models.DiningTable, as: 'tables' }]
    });
    expect(copiedSlot.tables.map((t) => t.id).sort()).toEqual([tableA.id, tableB.id].sort());
  });
});

describe('POST /api/slots/copy-week - existing bookings on the target week', () => {
  it('deletes (not archives) a target slot that has no bookings at all', async () => {
    await createSourceWeekSlot();
    const emptyTargetSlot = await createSlotOn(TARGET_WEEK);

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
    expect(response.data.weeks[0].replacedSlots).toBe(1);

    // No booking ever referenced it, so the old slot is fully replaced, not archived.
    expect(await models.Slot.findByPk(emptyTargetSlot.id)).toBeNull();
    expect(await models.Slot.count({ where: { date: TARGET_WEEK } })).toBe(1);
  });

  it('archives a target slot that only has a cancelled booking, and still replaces it', async () => {
    await createSourceWeekSlot();
    const existingTargetSlot = await createSlotOn(TARGET_WEEK);
    const cancelledBooking = await models.Booking.create({
      hikerId: hikerUser.id, slotId: existingTargetSlot.id, numberOfPeople: 2, status: 'CANCELLED'
    });

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
    expect(response.data.weeks[0].replacedSlots).toBe(1);

    await existingTargetSlot.reload();
    expect(existingTargetSlot.status).toBe('ARCHIVED');

    // The cancelled booking keeps its history: the archived slot is not deleted.
    await cancelledBooking.reload();
    expect(cancelledBooking.slotId).toBe(existingTargetSlot.id);

    const openSlotsOnTargetWeek = await models.Slot.findAll({ where: { date: TARGET_WEEK, status: 'OPEN' } });
    expect(openSlotsOnTargetWeek).toHaveLength(1);
  });

  it('rejects the whole request when a target week has an active booking, and changes nothing', async () => {
    await createSourceWeekSlot();
    const bookedSlot = await createSlotOn(TARGET_WEEK);
    await models.Booking.create({ hikerId: hikerUser.id, slotId: bookedSlot.id, numberOfPeople: 2, status: 'CONFIRMED' });

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(409);
    expect(response.data.error).toMatch(new RegExp(TARGET_WEEK));

    await bookedSlot.reload();
    expect(bookedSlot.status).toBe('OPEN');
    expect(await models.Slot.count({ where: { date: TARGET_WEEK } })).toBe(1);
  });
});

describe('POST /api/slots/copy-week - rollback (all or nothing)', () => {
  it('leaves every target week untouched when any one of them cannot be replaced', async () => {
    await createSourceWeekSlot();
    const bookedSlot = await createSlotOn(OTHER_TARGET_WEEK);
    await models.Booking.create({ hikerId: hikerUser.id, slotId: bookedSlot.id, numberOfPeople: 2, status: 'PENDING' });

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK, OTHER_TARGET_WEEK]));

    expect(response.status).toBe(409);

    // The clean target week (TARGET_WEEK) must not have been touched either:
    // the failure on OTHER_TARGET_WEEK must roll back the whole transaction.
    expect(await models.Slot.count({ where: { date: TARGET_WEEK } })).toBe(0);
    expect(await models.Slot.count({ where: { date: OTHER_TARGET_WEEK } })).toBe(1);
  });
});

// MH-154: optionally copy the menus together with the slots
describe('POST /api/slots/copy-week - menus', () => {
  async function employeeUserId() {
    const user = await models.User.findOne({ where: { email: 'employee.copy@test.it' } });
    return user.id;
  }

  async function createMenuOn(slot, overrides = {}) {
    return models.Menu.create({
      slotId: slot.id,
      managerId: await employeeUserId(),
      description: '**Polenta** with mushrooms',
      price: 18.5,
      ...overrides
    });
  }

  it('does not copy menus by default', async () => {
    const sourceSlot = await createSourceWeekSlot();
    await createMenuOn(sourceSlot);

    const response = await employee('POST', '/api/slots/copy-week', copyBody([TARGET_WEEK]));

    expect(response.status).toBe(201);
    expect(response.data.weeks[0].copiedMenus).toBe(0);
    const copiedSlot = await models.Slot.findOne({ where: { date: TARGET_WEEK } });
    expect(await models.Menu.count({ where: { slotId: copiedSlot.id } })).toBe(0);
  });

  it('rejects a non-boolean copyMenus', async () => {
    await createSourceWeekSlot();

    const response = await employee('POST', '/api/slots/copy-week', { ...copyBody([TARGET_WEEK]), copyMenus: 'yes' });

    expect(response.status).toBe(400);
    expect(await models.Slot.count({ where: { date: TARGET_WEEK } })).toBe(0);
  });

  it('copies every menu of the source slots onto every target week', async () => {
    const lunch = await createSourceWeekSlot();
    const dinner = await createSourceWeekSlot({ startTime: '19:00', meal: 'DINNER' });
    await createMenuOn(lunch);
    await createMenuOn(lunch, { description: 'Kids menu', price: null });
    await createMenuOn(dinner, { description: '- Soup\n- Stew', price: null });

    const response = await employee('POST', '/api/slots/copy-week', {
      ...copyBody([TARGET_WEEK, OTHER_TARGET_WEEK]),
      copyMenus: true
    });

    expect(response.status).toBe(201);
    expect(response.data.weeks.map((w) => w.copiedMenus)).toEqual([3, 3]);

    for (const week of [TARGET_WEEK, OTHER_TARGET_WEEK]) {
      const slots = await models.Slot.findAll({
        where: { date: week },
        include: [{ model: models.Menu, as: 'menus' }],
        order: [['startTime', 'ASC']]
      });
      expect(slots).toHaveLength(2);
      expect(slots[0].menus.map((m) => m.description).sort()).toEqual(['**Polenta** with mushrooms', 'Kids menu']);
      expect(slots[1].menus.map((m) => m.description)).toEqual(['- Soup\n- Stew']);
      const polenta = slots[0].menus.find((m) => m.description.startsWith('**Polenta'));
      expect(Number(polenta.price)).toBe(18.5);
    }

    // Source menus are untouched
    expect(await models.Menu.count({ where: { slotId: [lunch.id, dinner.id] } })).toBe(3);
  });

  it('creates independent copies: editing a copied menu does not change the original', async () => {
    const sourceSlot = await createSourceWeekSlot();
    const original = await createMenuOn(sourceSlot);

    await employee('POST', '/api/slots/copy-week', { ...copyBody([TARGET_WEEK]), copyMenus: true });

    const copiedSlot = await models.Slot.findOne({ where: { date: TARGET_WEEK } });
    const copy = await models.Menu.findOne({ where: { slotId: copiedSlot.id } });
    expect(copy.id).not.toBe(original.id);

    const update = await employee('PUT', `/api/menus/${copy.id}`, { description: 'Changed menu', price: 20 });
    expect(update.status).toBe(200);

    await original.reload();
    await copy.reload();
    expect(copy.description).toBe('Changed menu');
    expect(original.description).toBe('**Polenta** with mushrooms');
  });

  it('replaces the menus of a replaced target week', async () => {
    const sourceSlot = await createSourceWeekSlot();
    await createMenuOn(sourceSlot);
    const oldTargetSlot = await createSlotOn(TARGET_WEEK, { startTime: '13:00' });
    await createMenuOn(oldTargetSlot, { description: 'Old menu' });

    const response = await employee('POST', '/api/slots/copy-week', { ...copyBody([TARGET_WEEK]), copyMenus: true });

    expect(response.status).toBe(201);
    const descriptions = (await models.Menu.findAll({
      include: [{ model: models.Slot, as: 'slot', where: { date: TARGET_WEEK } }]
    })).map((m) => m.description);
    expect(descriptions).toEqual(['**Polenta** with mushrooms']);
  });
});
