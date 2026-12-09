import { test, expect } from './fixtures.js';

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(key, days) {
  const date = new Date(`${key}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

function slotsInWeek(slots, monday) {
  return slots.filter(slot => slot.date >= monday && slot.date <= addDays(monday, 6));
}

async function getSlots(page) {
  const response = await page.request.get('/api/slots');
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

async function loginAsEmployee(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('employee.demo@mountainhut.local');
  await page.getByLabel('Password', { exact: true }).fill('DemoEmployee123');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page).toHaveURL('/');
}

async function emptyDistantWeeks(page) {
  const slots = await getSlots(page);
  // Use the browser's local date, exactly as the week-copy panel does.
  const candidates = await page.evaluate(() => {
    const today = new Date();
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7));
    // Each test uses two of these weeks and the E2E database keeps slots between
    // tests, so there must be enough candidates for every test in this file.
    // The panel lists only the next 12 weeks (offsets 0-11): stay inside them.
    return Array.from({ length: 10 }, (_, index) => {
      const date = new Date(monday);
      date.setDate(date.getDate() + (2 + index) * 7);
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-');
    });
  });
  const empty = candidates.filter(week => slotsInWeek(slots, week).length === 0);
  expect(empty.length, 'Need two empty distant weeks. Prepare the E2E database before running.').toBeGreaterThanOrEqual(2);
  return empty.slice(0, 2);
}

async function createSlot(page, date, startTime, duration, meal, status, tableIds) {
  const response = await page.request.post('/api/slots', {
    data: { date, startTime, duration, meal, status, tableIds },
  });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

async function prepareSchedule(page) {
  await loginAsEmployee(page);
  const [sourceWeek, targetWeek] = await emptyDistantWeeks(page);
  const response = await page.request.get('/api/tables');
  expect(response.status(), await response.text()).toBe(200);
  const tables = await response.json();
  const table1 = tables.find(table => table.tableNumber === 1);
  const table3 = tables.find(table => table.tableNumber === 3);
  expect(table1).toBeDefined();
  expect(table3).toBeDefined();

  // Two different weekdays, times, meals, durations, statuses and table sets.
  const sourceSlots = [
    await createSlot(page, addDays(sourceWeek, 1), '12:30:00', 90, 'LUNCH', 'OPEN', [table1.id, table3.id]),
    await createSlot(page, addDays(sourceWeek, 4), '19:15:00', 120, 'DINNER', 'CLOSED', [table3.id]),
  ];
  return { sourceWeek, targetWeek, sourceSlots, table1 };
}

function copyPanel(page) {
  return page.getByRole('region', { name: 'Repeat a weekly schedule' });
}

async function weekLabel(page, week) {
  return page.evaluate(key => {
    const monday = new Date(`${key}T12:00:00`);
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    const short = date => date.toLocaleDateString('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short',
    });
    return `${short(monday)} – ${short(sunday)} ${sunday.getFullYear()}`;
  }, week);
}

async function targetOption(page, week) {
  const label = await weekLabel(page, week);
  return copyPanel(page).locator('.week-copy-target').filter({
    has: page.getByText(label, { exact: true }),
  });
}

async function openCopyPanel(page, sourceWeek) {
  await page.goto('/staff/slots');
  const panel = copyPanel(page);
  await panel.getByLabel('Week to copy').selectOption(sourceWeek);
  await expect(panel.getByLabel('Slots that will be copied')).toContainText('12:30 Lunch');
  await expect(panel.getByLabel('Slots that will be copied')).toContainText('19:15 Dinner');
  return panel;
}

function waitForCopy(page) {
  return page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/slots/copy-week' &&
    response.request().method() === 'POST');
}

// Compare persisted schedule data, including table assignments. IDs are not
// compared because copied slots are new records.
function slotDetails(slot, date = slot.date) {
  return {
    date,
    startTime: String(slot.startTime).slice(0, 5),
    duration: slot.duration,
    meal: slot.meal,
    status: slot.status,
    totalCapacity: slot.totalCapacity,
    tableIds: slot.tables.map(table => table.id).sort((a, b) => a - b),
  };
}

async function expectCopiedSchedule(page, schedule) {
  const { sourceWeek, targetWeek, sourceSlots } = schedule;
  const slots = await getSlots(page);
  expect(slotsInWeek(slots, sourceWeek).map(slot => slotDetails(slot)))
    .toEqual(sourceSlots.map(slot => slotDetails(slot)));
  expect(slotsInWeek(slots, targetWeek).map(slot => slotDetails(slot)))
    .toEqual([
      slotDetails(sourceSlots[0], addDays(targetWeek, 1)),
      slotDetails(sourceSlots[1], addDays(targetWeek, 4)),
    ]);
}

async function showCalendarWeek(page, week) {
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const steps = await page.evaluate(key => {
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const target = new Date(`${key}T00:00:00`);
    return Math.round((target - monday) / (7 * 86400000));
  }, week);
  for (let i = 0; i < steps; i++) {
    await page.getByRole('button', { name: 'Next period' }).click();
  }
}

async function expectCalendarSlot(page, slot, date) {
  const dayLabel = await page.evaluate(key =>
    new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', {
      weekday: 'long', month: 'short', day: 'numeric',
    }), date);
  const row = page.getByRole('region', { name: dayLabel, exact: true })
    .getByRole('row').filter({ has: page.getByRole('cell', {
      name: String(slot.startTime).slice(0, 5), exact: true,
    }) });
  await expect(row).toBeVisible();
  await expect(row.getByRole('cell', { name: slot.meal, exact: true })).toBeVisible();
  await expect(row.getByRole('cell', { name: slot.status, exact: true })).toBeVisible();
}

test('MH-102: employee copies a schedule to an empty week', async ({ page }) => {
  const schedule = await prepareSchedule(page);
  const panel = await openCopyPanel(page, schedule.sourceWeek);
  const target = await targetOption(page, schedule.targetWeek);
  await expect(target).toContainText('Empty');
  await target.getByRole('checkbox').check();

  const responsePromise = waitForCopy(page);
  await panel.getByRole('button', { name: 'Copy to 1 week', exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  await expect(panel.getByRole('status')).toContainText('2 slots created');

  // Reload to verify the new schedule is really persisted, not just displayed.
  await page.reload();
  await showCalendarWeek(page, schedule.targetWeek);
  await expectCalendarSlot(page, schedule.sourceSlots[0], addDays(schedule.targetWeek, 1));
  await expectCalendarSlot(page, schedule.sourceSlots[1], addDays(schedule.targetWeek, 4));
  await expectCopiedSchedule(page, schedule);
});

test('MH-102: employee confirms replacement of an existing schedule', async ({ page }) => {
  const schedule = await prepareSchedule(page);
  await createSlot(page, addDays(schedule.targetWeek, 2), '15:00:00', 60,
    'LUNCH', 'OPEN', [schedule.table1.id]);
  const panel = await openCopyPanel(page, schedule.sourceWeek);
  const target = await targetOption(page, schedule.targetWeek);
  await expect(target).toContainText('1 slot – will be replaced');
  await target.getByRole('checkbox').check();
  await panel.getByRole('button', { name: 'Copy to 1 week', exact: true }).click();

  const confirmation = panel.getByRole('alertdialog');
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText('completely replaced');
  const responsePromise = waitForCopy(page);
  await confirmation.getByRole('button', { name: 'Replace and copy', exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  await expect(panel.getByRole('status')).toContainText('2 slots created, 1 old slot replaced');
  await expectCopiedSchedule(page, schedule);
});

test('MH-102: a target week with an active reservation cannot be replaced', async ({ page, browser }) => {
  const schedule = await prepareSchedule(page);
  const oldSlot = await createSlot(page, addDays(schedule.targetWeek, 2), '15:00:00', 60,
    'LUNCH', 'OPEN', [schedule.table1.id]);
  const panel = await openCopyPanel(page, schedule.sourceWeek);
  const target = await targetOption(page, schedule.targetWeek);
  await target.getByRole('checkbox').check();
  await panel.getByRole('button', { name: 'Copy to 1 week', exact: true }).click();
  const confirmation = panel.getByRole('alertdialog');
  await expect(confirmation).toBeVisible();

  // A real hiker books after the employee selected the target. This checks
  // the server-side rejection even when the employee's view is stale.
  const hiker = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
      const login = await hiker.request.post('/api/auth/login', {
        data: { email: 'hiker.demo@mountainhut.local', password: 'DemoHiker123' },
      });
      expect(login.status(), await login.text()).toBe(200);
      const booking = await hiker.request.post('/api/bookings', {
        data: { slotId: oldSlot.id, numberOfPeople: 1 },
      });
      expect(booking.status(), await booking.text()).toBe(201);
  } finally {
    await hiker.close();
  }

  const responsePromise = waitForCopy(page);
  await confirmation.getByRole('button', { name: 'Replace and copy', exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(409);
  await expect(panel.getByRole('alert')).toContainText('has active bookings and cannot be replaced');
  await expect(panel.getByRole('alert')).toContainText('Nothing was copied.');

  const slots = await getSlots(page);
  const remaining = slotsInWeek(slots, schedule.targetWeek);
  expect(remaining).toHaveLength(1);
  expect(remaining[0].id).toBe(oldSlot.id);
  expect(slotDetails(remaining[0])).toEqual(slotDetails(oldSlot));
  expect(Number(remaining[0].activeBookingCount)).toBe(1);
  expect(slotsInWeek(slots, schedule.sourceWeek).map(slot => slotDetails(slot)))
    .toEqual(schedule.sourceSlots.map(slot => slotDetails(slot)));

  // Once refreshed, the UI must also prevent selecting the booked week.
  await page.reload();
  await copyPanel(page).getByLabel('Week to copy').selectOption(schedule.sourceWeek);
  const bookedTarget = await targetOption(page, schedule.targetWeek);
  await expect(bookedTarget).toContainText('Has bookings');
  await expect(bookedTarget.getByRole('checkbox')).toBeDisabled();
});

// MH-154: optionally copy the menus together with the slots.

async function createMenu(page, slot, description, price) {
  const response = await page.request.post('/api/menus', {
    data: { slotId: slot.id, description, price },
  });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

async function menusForSlot(page, slotId) {
  const response = await page.request.get(`/api/menus?slotId=${slotId}`);
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

function menuDetails(menu) {
  return { description: menu.description, price: menu.price === null ? null : Number(menu.price) };
}

// Target-week slots in the same order as the source slots (Tuesday lunch, Friday dinner).
async function targetWeekSlots(page, targetWeek) {
  const slots = slotsInWeek(await getSlots(page), targetWeek);
  expect(slots.map(slot => slot.date)).toEqual([addDays(targetWeek, 1), addDays(targetWeek, 4)]);
  return slots;
}

// The MH-154 tests delete everything they created (no bookings are involved),
// so they reuse the same empty weeks instead of using up new ones.
async function cleanupSchedule(page, { sourceWeek, targetWeek }) {
  const slots = await getSlots(page);
  for (const slot of [...slotsInWeek(slots, sourceWeek), ...slotsInWeek(slots, targetWeek)]) {
    for (const menu of await menusForSlot(page, slot.id)) {
      const response = await page.request.delete(`/api/menus/${menu.id}`);
      expect(response.status(), await response.text()).toBe(204);
    }
    const response = await page.request.delete(`/api/slots/${slot.id}`);
    expect(response.status(), await response.text()).toBe(204);
  }
}

async function copyToTarget(page, schedule, { withMenus }) {
  const panel = await openCopyPanel(page, schedule.sourceWeek);
  const target = await targetOption(page, schedule.targetWeek);
  await target.getByRole('checkbox').check();

  const copyMenus = panel.getByRole('checkbox', { name: 'Also copy the menus', exact: true });
  await expect(copyMenus).not.toBeChecked();
  if (withMenus) {
    await copyMenus.check();
    await expect(panel.getByText(/You are copying 2 slots with their menus/)).toBeVisible();
  }

  const responsePromise = waitForCopy(page);
  await panel.getByRole('button', { name: 'Copy to 1 week', exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  expect(response.request().postDataJSON().copyMenus).toBe(withMenus);
  return panel;
}

test('MH-154: employee copies a schedule together with its menus', async ({ page }) => {
  const schedule = await prepareSchedule(page);
  try {
    const [lunch, dinner] = schedule.sourceSlots;
    const lunchMenus = [
      await createMenu(page, lunch, '**Polenta** with mushrooms', 18.5),
      await createMenu(page, lunch, '- Kids menu\n  - Pasta', null),
    ];
    const dinnerMenu = await createMenu(page, dinner, '*Venison stew*', 22);

    const panel = await copyToTarget(page, schedule, { withMenus: true });
    await expect(panel.getByRole('status')).toContainText('2 slots created, 3 menus copied');
    await expect(panel.getByRole('status')).toContainText('You can edit the copied menus in the Menus page.');

    // Slots are copied as before, and each copy has the same menus as its source slot.
    await expectCopiedSchedule(page, schedule);
    const [copiedLunch, copiedDinner] = await targetWeekSlots(page, schedule.targetWeek);
    const copiedLunchMenus = await menusForSlot(page, copiedLunch.id);
    const copiedDinnerMenus = await menusForSlot(page, copiedDinner.id);
    const byDescription = (a, b) => a.description.localeCompare(b.description);
    expect(copiedLunchMenus.map(menuDetails).sort(byDescription))
      .toEqual(lunchMenus.map(menuDetails).sort(byDescription));
    expect(copiedDinnerMenus.map(menuDetails)).toEqual([menuDetails(dinnerMenu)]);

    // The copies are independent records: editing one leaves the source week untouched.
    const sourceIds = [...lunchMenus, dinnerMenu].map(menu => menu.id);
    [...copiedLunchMenus, ...copiedDinnerMenus].forEach(menu => expect(sourceIds).not.toContain(menu.id));
    const copiedDinnerMenu = copiedDinnerMenus[0];
    const update = await page.request.put(`/api/menus/${copiedDinnerMenu.id}`, {
      data: { description: '*Venison stew* with polenta', price: 24 },
    });
    expect(update.status(), await update.text()).toBe(200);

    expect((await menusForSlot(page, copiedDinner.id)).map(menuDetails))
      .toEqual([{ description: '*Venison stew* with polenta', price: 24 }]);
    expect((await menusForSlot(page, dinner.id)).map(menuDetails)).toEqual([menuDetails(dinnerMenu)]);
    expect(await menusForSlot(page, lunch.id)).toHaveLength(2);
  } finally {
    await cleanupSchedule(page, schedule);
  }
});

test('MH-154: without the option only the slots are copied', async ({ page }) => {
  const schedule = await prepareSchedule(page);
  try {
    const [lunch, dinner] = schedule.sourceSlots;
    await createMenu(page, lunch, '**Polenta** with mushrooms', 18.5);
    await createMenu(page, dinner, '*Venison stew*', 22);

    const panel = await copyToTarget(page, schedule, { withMenus: false });
    await expect(panel.getByRole('status')).toContainText('2 slots created');
    await expect(panel.getByRole('status')).not.toContainText('menus copied');

    await expectCopiedSchedule(page, schedule);
    for (const slot of await targetWeekSlots(page, schedule.targetWeek)) {
      expect(await menusForSlot(page, slot.id)).toEqual([]);
    }
    // Source menus are not affected by the copy.
    expect(await menusForSlot(page, lunch.id)).toHaveLength(1);
    expect(await menusForSlot(page, dinner.id)).toHaveLength(1);
  } finally {
    await cleanupSchedule(page, schedule);
  }
});
