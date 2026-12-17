import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowser, login } from '../helpers/apiBrowser.js';
import { createBookingTestUsers, TEST_PASSWORD } from '../helpers/bookingFixtures.js';
import { startTestApp } from '../helpers/testApp.js';


const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail,
      on: vi.fn(),
      verify: vi.fn().mockResolvedValue(true)
    }))
  }
}));

const ALERTS = '/api/hike-alerts';
const HOUR = 60 * 60 * 1000;
const RETURN_TIME = new Date('2025-01-15T12:00:00Z');
const DESTINATION = 'Rifugio Vittorio Sella';
let testApp;
let models;
let users;
let detectOverdueHikes;
let runOverdueHikeCheck;
let originalDbPath;

beforeAll(async () => {
  originalDbPath = process.env.DB_PATH;
  testApp = await startTestApp('mh204-hike-alerts-');
  ({ models } = testApp);
  users = await createBookingTestUsers(models, testApp.hashPassword);
  users.secondWarden = await models.User.create({
    firstName: 'Second', lastName: 'Warden',
    email: 'second-warden@test.it', role: 'WARDEN',
    passwordHash: users.warden.passwordHash
  });

  // Import after startTestApp sets DB_PATH, so all services use its SQLite DB.
  ({ detectOverdueHikes } = await import('../../src/services/overdueDetectionService.js'));
  ({ runOverdueHikeCheck } = await import('../../src/services/overdueHikeScheduler.js'));
}, 20000);

beforeEach(async () => {
  await models.HikeEmailDelivery.destroy({ where: {} });
  await models.HikeAlert.destroy({ where: {} });
  await models.HikePartyMember.destroy({ where: {} });
  await models.Hike.destroy({ where: {} });
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: 'mh204-test-email' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  try {
    if (testApp) await testApp.stop();
  } finally {
    if (originalDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = originalDbPath;
  }
}, 20000);

function loginAs(role) {
  return login(testApp.baseUrl, users[role].email, TEST_PASSWORD);
}

function ackPath(id) {
  return `${ALERTS}/${id}/ack`;
}

async function createHike(overrides = {}) {
  return models.Hike.create({
    hikerId: users.hiker.id,
    destination: DESTINATION,
    departureTime: new Date(RETURN_TIME.getTime() - 4 * HOUR),
    expectedReturnTime: RETURN_TIME,
    status: 'ONGOING',
    ...overrides
  });
}

async function createAlert(hike, level = 2) {
  return models.HikeAlert.create({
    hikeId: hike.id,
    level,
    createdAt: new Date(RETURN_TIME.getTime() + level * HOUR)
  });
}

async function pending(browser) {
  const response = await browser('GET', ALERTS);
  expect(response.status).toBe(200);
  expect(Array.isArray(response.data)).toBe(true);
  return response.data;
}

async function alertLevels(hike) {
  const rows = await models.HikeAlert.findAll({
    where: { hikeId: hike.id }, order: [['level', 'ASC']]
  });
  return rows.map(row => row.level);
}

async function deliveries(hike) {
  return models.HikeEmailDelivery.findAll({
    where: { hikeId: hike.id }, order: [['wardenId', 'ASC'], ['event', 'ASC']]
  });
}

// Fake Date only: SQLite, HTTP, Sequelize's pool and timeout callbacks keep
// real timers. We explicitly await each real monitoring cycle, not a sleep.
function freezeClock() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(RETURN_TIME);
}

function setOverdueTime(hours) {
  vi.setSystemTime(new Date(RETURN_TIME.getTime() + hours * HOUR));
}

function expectOverdueEmail(mail, warden, hike, level) {
  expect(mail.to).toBe(warden.email);
  expect(mail.subject).toBe(`Missing hiker alert #${hike.id} - ${level}h overdue`);
  expect(mail.html).toContain(`${users.hiker.firstName} ${users.hiker.lastName}`);
  expect(mail.html).toContain(hike.destination);
  expect(mail.html).toContain('Expected return');
  expect(mail.html).toContain(`${level} hours overdue`);
}

function expectWardenDeliveries(rows, event) {
  expect(rows).toHaveLength(2);
  expect(rows.map(row => row.wardenId)).toEqual(
    [users.warden.id, users.secondWarden.id].sort((a, b) => a - b)
  );
  expect(rows.every(row => row.event === event)).toBe(true);
}

describe('Alerts API: authentication, roles and acknowledgements (MH-204)', () => {
  it('rejects unauthenticated reads and acknowledgements with 401', async () => {
    const alert = await createAlert(await createHike());
    const browser = createBrowser(testApp.baseUrl);
    expect((await browser('GET', ALERTS)).status).toBe(401);
    expect((await browser('PATCH', ackPath(`overdue-${alert.id}`))).status).toBe(401);
    expect(await models.HikeAlert.count()).toBe(1);
  });

  it('rejects hikers on both alert endpoints with 403', async () => {
    const alert = await createAlert(await createHike());
    const browser = await loginAs('hiker');
    expect((await browser('GET', ALERTS)).status).toBe(403);
    expect((await browser('PATCH', ackPath(`overdue-${alert.id}`))).status).toBe(403);
    expect(await models.HikeAlert.count()).toBe(1);
  });

  it.each(['employee', 'warden'])('allows %s to read and acknowledge an overdue alert', async role => {
    const hike = await createHike();
    const alert = await createAlert(hike);
    const browser = await loginAs(role);
    const id = `overdue-${alert.id}`;
    expect(await pending(browser)).toEqual([{
      id, type: 'OVERDUE', level: 2,
      hikeId: hike.id, destination: DESTINATION,
      expectedReturnTime: RETURN_TIME.toISOString(),
      createdAt: alert.createdAt.toISOString(),
      hiker: {
        id: users.hiker.id,
        firstName: users.hiker.firstName,
        lastName: users.hiker.lastName
      }
    }]);
    expect((await browser('PATCH', ackPath(id))).status).toBe(204);
    expect(await pending(browser)).toEqual([]);
    expect((await hike.reload()).status).toBe('ONGOING');
    expect(await models.HikeAlert.findByPk(alert.id)).not.toBeNull();
  });

  it('dismisses only the selected alert in the current session, idempotently', async () => {
    const hike = await createHike();
    const first = await createAlert(hike, 2);
    const second = await createAlert(hike, 3);
    const employee = await loginAs('employee');
    const otherEmployeeSession = await loginAs('employee');
    const warden = await loginAs('warden');
    const ids = [`overdue-${first.id}`, `overdue-${second.id}`];
    expect((await pending(employee)).map(row => row.id)).toEqual(ids);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await employee('PATCH', ackPath(ids[0]))).status).toBe(204);
    }
    expect((await pending(employee)).map(row => row.id)).toEqual([ids[1]]);
    expect((await pending(otherEmployeeSession)).map(row => row.id)).toEqual(ids);
    expect((await pending(warden)).map(row => row.id)).toEqual(ids);
    expect(await alertLevels(hike)).toEqual([2, 3]);
    expect((await employee('POST', '/api/auth/logout')).status).toBe(204);
    const newSession = await loginAs('employee');
    expect((await pending(newSession)).map(row => row.id)).toEqual(ids);
  });

  it('rejects malformed notification identifiers with 400', async () => {
    const browser = await loginAs('warden');
    for (const id of ['bad-id', 'overdue-0', 'returned-01', 'overdue-9007199254740992']) {
      expect((await browser('PATCH', ackPath(id))).status).toBe(400);
    }
  });

  it('returns 404 for nonexistent alerts and excludes cancelled hikes', async () => {
    const cancelled = await createHike({ status: 'CANCELLED' });
    const alert = await createAlert(cancelled);
    const browser = await loginAs('employee');
    expect(await pending(browser)).toEqual([]);
    for (const id of [`overdue-${alert.id}`, 'overdue-999999', 'returned-999999']) {
      expect((await browser('PATCH', ackPath(id))).status).toBe(404);
    }
  });

  it('replaces overdue alerts with one returned notification after real hike closure', async () => {
    const hike = await createHike();
    const alert = await createAlert(hike, 2);
    await createAlert(hike, 3);
    const staff = await loginAs('warden');
    const hiker = await loginAs('hiker');
    expect(await pending(staff)).toHaveLength(2);
    expect((await staff('PATCH', ackPath(`overdue-${alert.id}`))).status).toBe(204);
    expect((await hiker('PATCH', `/api/hikes/${hike.id}/close`)).status).toBe(200);
    expect(await pending(staff)).toEqual([expect.objectContaining({
      id: `returned-${hike.id}`, type: 'RETURNED', hikeId: hike.id,
      level: null, createdAt: null, destination: DESTINATION
    })]);
    expect((await staff('PATCH', ackPath(`overdue-${alert.id}`))).status).toBe(404);
    expect((await staff('PATCH', ackPath(`returned-${hike.id}`))).status).toBe(204);
    expect(await pending(staff)).toEqual([]);
    expect((await hike.reload()).status).toBe('RETURNED');
    expect(await alertLevels(hike)).toEqual([2, 3]);
  });
});

describe('Overdue detection with real database and fake clock (MH-204)', () => {
  beforeEach(freezeClock);

  it('creates no alert before two hours, then persists one at the exact threshold', async () => {
    const hike = await createHike();
    vi.setSystemTime(new Date(RETURN_TIME.getTime() + 2 * HOUR - 1));
    expect(await detectOverdueHikes()).toEqual([]);
    expect(await alertLevels(hike)).toEqual([]);
    vi.setSystemTime(new Date(RETURN_TIME.getTime() + 2 * HOUR));
    const created = await detectOverdueHikes();
    expect(created).toHaveLength(1);
    expect(created[0].hikeId).toBe(hike.id);
    expect(created[0].level).toBe(2);
    expect(await alertLevels(hike)).toEqual([2]);
    const persisted = await models.HikeAlert.findByPk(created[0].id);
    expect(persisted.createdAt.toISOString()).toBe(new Date(Date.now()).toISOString());

    // Confirm the detected alert is visible through the real HTTP API.
    vi.useRealTimers();
    const staff = await loginAs('employee');
    expect(await pending(staff)).toEqual([expect.objectContaining({
      id: `overdue-${created[0].id}`, hikeId: hike.id, level: 2
    })]);
  });

  it('creates each new threshold as time advances, without duplicate alerts', async () => {
    const hike = await createHike();
    for (const hour of [2, 3, 4, 5, 6]) {
      setOverdueTime(hour);
      const created = await detectOverdueHikes();
      expect(created.map(row => row.level)).toEqual([hour]);
      expect(await detectOverdueHikes()).toEqual([]);
      expect(await alertLevels(hike)).toEqual(Array.from({ length: hour - 1 }, (_, i) => i + 2));
    }
    setOverdueTime(10);
    expect(await detectOverdueHikes()).toEqual([]);
    expect(await alertLevels(hike)).toEqual([2, 3, 4, 5, 6]);
  });

  it('backfills missing thresholds after a late check but caps them at level six', async () => {
    const hike = await createHike();
    const existing = await createAlert(hike, 3);
    setOverdueTime(8);
    expect((await detectOverdueHikes()).map(row => row.level)).toEqual([2, 4, 5, 6]);
    expect(await alertLevels(hike)).toEqual([2, 3, 4, 5, 6]);
    expect(await models.HikeAlert.findByPk(existing.id)).not.toBeNull();
    expect(await detectOverdueHikes()).toEqual([]);
  });

  it('ignores returned, cancelled and not-yet-due hikes in the real database', async () => {
    const ongoing = await createHike();
    const returned = await createHike({ status: 'RETURNED' });
    const cancelled = await createHike({ status: 'CANCELLED' });
    const future = await createHike({ expectedReturnTime: new Date(RETURN_TIME.getTime() + 8 * HOUR) });
    await createAlert(returned);
    setOverdueTime(3);
    const created = await detectOverdueHikes();
    expect(created.map(row => row.hikeId)).toEqual([ongoing.id, ongoing.id]);
    expect(await alertLevels(ongoing)).toEqual([2, 3]);
    expect(await alertLevels(returned)).toEqual([2]);
    expect(await alertLevels(cancelled)).toEqual([]);
    expect(await alertLevels(future)).toEqual([]);
  });
});

describe('Monitoring cycle and warden email delivery (MH-204)', () => {
  beforeEach(() => {
    freezeClock();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('sends nothing before the threshold, then sends real email content only to wardens', async () => {
    const hike = await createHike();
    setOverdueTime(1.99);
    await runOverdueHikeCheck();
    expect(sendMail).not.toHaveBeenCalled();
    expect(await deliveries(hike)).toEqual([]);
    setOverdueTime(2);
    await runOverdueHikeCheck();
    expect(await alertLevels(hike)).toEqual([2]);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const mails = sendMail.mock.calls.map(([mail]) => mail);
    for (const warden of [users.warden, users.secondWarden]) {
      expectOverdueEmail(mails.find(mail => mail.to === warden.email), warden, hike, 2);
    }
    expectWardenDeliveries(await deliveries(hike), 'OVERDUE_2');
  });

  it('does not resend successful notifications and sends only the next new threshold', async () => {
    const hike = await createHike();
    setOverdueTime(2);
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(2);
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(2);
    setOverdueTime(3);
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(4);
    const newMails = sendMail.mock.calls.slice(2).map(([mail]) => mail);
    for (const warden of [users.warden, users.secondWarden]) {
      expectOverdueEmail(newMails.find(mail => mail.to === warden.email), warden, hike, 3);
    }
    expect(await alertLevels(hike)).toEqual([2, 3]);
    const rows = await deliveries(hike);
    expectWardenDeliveries(rows.filter(row => row.event === 'OVERDUE_2'), 'OVERDUE_2');
    expectWardenDeliveries(rows.filter(row => row.event === 'OVERDUE_3'), 'OVERDUE_3');
    expect(rows).toHaveLength(4);
  });

  it('retries failed SMTP delivery without resending to a successfully notified warden', async () => {
    const hike = await createHike();
    const error = new Error('Simulated SMTP failure');
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockImplementation(mail => mail.to === users.warden.email
      ? Promise.reject(error) : Promise.resolve({ messageId: 'successful-email' }));
    setOverdueTime(2);
    await runOverdueHikeCheck();
    expect(logError).toHaveBeenCalledWith(error);
    expect(await alertLevels(hike)).toEqual([2]);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const firstRows = await deliveries(hike);
    expect(firstRows).toHaveLength(1);
    expect(firstRows[0].wardenId).toBe(users.secondWarden.id);
    expect(firstRows[0].event).toBe('OVERDUE_2');

    sendMail.mockClear();
    sendMail.mockResolvedValue({ messageId: 'retry-success' });
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expectOverdueEmail(sendMail.mock.calls[0][0], users.warden, hike, 2);
    expectWardenDeliveries(await deliveries(hike), 'OVERDUE_2');
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('sends one returned email only to a previously notified warden after hike closure', async () => {
    const hike = await createHike();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockImplementation(mail => mail.to === users.secondWarden.email
      ? Promise.reject(new Error('Simulated SMTP failure'))
      : Promise.resolve({ messageId: 'successful-email' }));
    setOverdueTime(2);
    await runOverdueHikeCheck();
    const before = await deliveries(hike);
    expect(before).toHaveLength(1);
    expect(before[0].wardenId).toBe(users.warden.id);
    expect(before[0].event).toBe('OVERDUE_2');

    vi.useRealTimers();
    const hiker = await loginAs('hiker');
    expect((await hiker('PATCH', `/api/hikes/${hike.id}/close`)).status).toBe(200);
    freezeClock();
    setOverdueTime(6);
    sendMail.mockClear();
    sendMail.mockResolvedValue({ messageId: 'returned-email' });
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toEqual(expect.objectContaining({
      to: users.warden.email,
      subject: `Hiker returned safely #${hike.id}`,
      html: expect.stringContaining('Safe arrival confirmed')
    }));
    expect(await alertLevels(hike)).toEqual([2]);
    expect((await deliveries(hike)).map(row => [row.wardenId, row.event])).toEqual([
      [users.warden.id, 'OVERDUE_2'], [users.warden.id, 'RETURNED']
    ]);
    await runOverdueHikeCheck();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(await models.HikeEmailDelivery.count({ where: { hikeId: hike.id } })).toBe(2);
  });
});
