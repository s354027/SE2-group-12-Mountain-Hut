import { test as base, expect } from './fixtures.js';

const TITLE = 'MH-106 Lunch menu';
const ORIGINAL = `**${TITLE}**\n*Vegetarian option*\n- Vegetable soup\n  - Homemade bread`;
const EDITED = ORIGINAL.replace('Vegetarian option', 'Vegan option');
const PRICE = 18.5;
const NEW_PRICE = 21;

function dateKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

async function checkedJson(response, status) {
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

async function loginAsEmployee(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('employee.demo@mountainhut.local');
  await page.getByLabel('Password', { exact: true }).fill('DemoEmployee123');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL('/');
}

async function createSlot(page, date, tableId) {
  return checkedJson(await page.request.post('/api/slots', {
    data: {
      date, startTime: '12:30:00', duration: 90,
      meal: 'LUNCH', status: 'OPEN', tableIds: [tableId],
    },
  }), 201);
}

async function menusForSlot(page, slot) {
  return checkedJson(await page.request.get(`/api/menus?slotId=${slot.id}`), 200);
}

async function seedMenu(page, slot) {
  // Setup only: the feature under test is exercised through the real UI.
  return checkedJson(await page.request.post('/api/menus', {
    data: { slotId: slot.id, description: ORIGINAL, price: PRICE },
  }), 201);
}

// Each test gets its own two future slots, away from the seeded seven days.
// Find an empty week so other slot/schedule tests cannot collide with these.
// The existing fixture resets bookings; it does not reset menus or slots.
const test = base.extend({
  menuSlots: async ({ page }, use) => {
    await loginAsEmployee(page);
    const existing = await checkedJson(await page.request.get('/api/slots'), 200);
    const tables = await checkedJson(await page.request.get('/api/tables'), 200);
    expect(tables.length).toBeGreaterThan(0);

    const monday = new Date();
    monday.setHours(12, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    let week;
    for (let offset = 3; offset <= 10; offset += 1) {
      const start = addDays(monday, offset * 7);
      const end = addDays(start, 6);
      if (!existing.some(slot => slot.date >= dateKey(start) && slot.date <= dateKey(end))) {
        week = { offset, start };
        break;
      }
    }
    expect(week, 'An empty future week is required for isolated menu tests').toBeDefined();

    const created = [];
    try {
      const source = await createSlot(page, dateKey(addDays(week.start, 1)), tables[0].id);
      created.push(source);
      const target = await createSlot(page, dateKey(addDays(week.start, 3)), tables[0].id);
      created.push(target);
      await use({ source, target, offset: week.offset });
    } finally {
      // Delete only the data created by this fixture, including on failure.
      // Never delete or edit the seeded menus used by meal-details.spec.js.
      for (const slot of created.reverse()) {
        for (const menu of await menusForSlot(page, slot)) {
          const response = await page.request.delete(`/api/menus/${menu.id}`);
          expect(response.status(), await response.text()).toBe(204);
        }
        const response = await page.request.delete(`/api/slots/${slot.id}`);
        expect(response.status(), await response.text()).toBe(204);
      }
    }
  },
});

async function openMenu(page, slot, offset) {
  // Reopening via navigation reloads the slot data and persisted menus.
  await page.goto('/staff/menus');
  await expect(page.getByRole('heading', { name: 'Menus', exact: true })).toBeVisible();
  for (let i = 0; i < offset; i += 1) {
    await page.getByRole('button', { name: 'Next week', exact: true }).click();
  }
  const name = `Manage menu ${slot.date} ${slot.startTime.slice(0, 5)} ${slot.meal}`;
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Lunch menu', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

function menuEditor(dialog) {
  return dialog.getByRole('textbox', { name: 'Menu', exact: true });
}

function savedMenu(dialog) {
  return dialog.locator('.menus-list > .menus-card');
}

// Select text in the contenteditable using the browser's Selection API.
// This only moves the selection; the real toolbar and input events perform
// all formatting, so the test exercises the actual rich-text editor.
async function selectEditorText(editor, first, last = first) {
  await editor.evaluate((element, { first, last }) => {
    element.focus();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let startNode;
    let endNode;
    let node;
    while ((node = walker.nextNode())) {
      if (!startNode && node.textContent.includes(first)) startNode = node;
      if (startNode && node.textContent.includes(last)) {
        endNode = node;
        break;
      }
    }
    if (!startNode || !endNode) throw new Error(`Could not select ${first} to ${last}`);
    const range = document.createRange();
    range.setStart(startNode, startNode.textContent.indexOf(first));
    range.setEnd(endNode, endNode.textContent.indexOf(last) + last.length);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, { first, last });
}

async function enterFormattedMenu(dialog) {
  const editor = menuEditor(dialog);
  const toolbar = dialog.getByRole('group', { name: 'Menu formatting' });
  await editor.fill(`${TITLE}\nVegetarian option\nVegetable soup\nHomemade bread`);
  await selectEditorText(editor, TITLE);
  await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
  await selectEditorText(editor, 'Vegetarian option');
  await toolbar.getByRole('button', { name: 'Italic', exact: true }).click();
  await selectEditorText(editor, 'Vegetable soup', 'Homemade bread');
  await toolbar.getByRole('button', { name: 'Bullet list', exact: true }).click();
  await selectEditorText(editor, 'Homemade bread');
  await toolbar.getByRole('button', { name: 'Indent', exact: true }).click();
  await dialog.getByLabel('Price (€, optional)', { exact: true }).fill(String(PRICE));
}

async function expectFormatting(container, option = 'Vegetarian option') {
  await expect(container.locator('strong')).toHaveText(TITLE);
  await expect(container.locator('em')).toHaveText(option);
  await expect(container.locator('ul > li').filter({ hasText: 'Vegetable soup' })).toHaveCount(1);
  await expect(container.locator('ul > li > ul > li')).toHaveText('Homemade bread');
}

async function expectSavedMenu(dialog, option = 'Vegetarian option', price = PRICE) {
  const card = savedMenu(dialog);
  await expect(card).toHaveCount(1);
  await expectFormatting(card.locator('.menus-card-body'), option);
  await expect(card.locator('.menus-price')).toHaveText(`€${price.toFixed(2)}`);
}

async function saveMenu(page, dialog, { id } = {}) {
  const method = id === undefined ? 'POST' : 'PUT';
  const path = id === undefined ? '/api/menus' : `/api/menus/${id}`;
  const pending = page.waitForResponse(response =>
    response.request().method() === method && new URL(response.url()).pathname === path);
  await dialog.getByRole('button', { name: id === undefined ? 'Add menu' : 'Save changes', exact: true }).click();
  const menu = await checkedJson(await pending, id === undefined ? 201 : 200);
  await expect(dialog.getByRole('status')).toHaveText('Menu saved.');
  return menu;
}

async function reuseMenu(page, dialog, original) {
  const select = dialog.getByLabel('Reuse a previous menu', { exact: true });
  await expect(select.locator(`option[value="${original.id}"]`)).toHaveCount(1);
  await select.selectOption(String(original.id));
  await expectFormatting(dialog.locator('.menus-reuse-preview'));
  await dialog.getByRole('button', { name: 'Use this menu', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Previous menu copied');
  await expectFormatting(menuEditor(dialog));
  await expect(dialog.getByLabel('Price (€, optional)', { exact: true })).toHaveValue(String(PRICE));
  return saveMenu(page, dialog);
}

function expectMenuData(menu, slot, description = ORIGINAL, price = PRICE) {
  expect(menu.slotId).toBe(slot.id);
  expect(menu.description).toBe(description);
  expect(Number(menu.price)).toBe(price);
}

test('MH-106: employee creates a menu with bold, italic and nested bullet lists', async ({ page, menuSlots }) => {
  const { source, offset } = menuSlots;
  let dialog = await openMenu(page, source, offset);
  await expect(dialog.getByText('No menu defined for this slot yet.')).toBeVisible();
  await enterFormattedMenu(dialog);
  const created = await saveMenu(page, dialog);
  expectMenuData(created, source);
  await expectSavedMenu(dialog);

  dialog = await openMenu(page, source, offset);
  await expectSavedMenu(dialog);
  const persisted = await menusForSlot(page, source);
  expect(persisted).toHaveLength(1);
  expect(persisted[0].id).toBe(created.id);
  expectMenuData(persisted[0], source);

  // The same stored formatting must also appear on the public Meals page.
  await page.goto('/meals');
  await page.getByLabel('Select a date').fill(source.date);
  const lunch = page.locator('article.meals-card').filter({
    has: page.getByRole('heading', { name: 'Lunch', exact: true }),
  });
  await expectFormatting(lunch.locator('.meals-description'));
  await expect(lunch.getByText('€18.50', { exact: true })).toBeVisible();
});

test('MH-106: employee reuses a previous menu for a different slot', async ({ page, menuSlots }) => {
  const { source, target, offset } = menuSlots;
  const original = await seedMenu(page, source);
  let dialog = await openMenu(page, target, offset);
  await expect(dialog.getByText('No menu defined for this slot yet.')).toBeVisible();
  const copied = await reuseMenu(page, dialog, original);
  expect(copied.id).not.toBe(original.id);
  expectMenuData(copied, target);
  await expectSavedMenu(dialog);

  dialog = await openMenu(page, target, offset);
  await expectSavedMenu(dialog);
  const targetMenus = await menusForSlot(page, target);
  expect(targetMenus).toHaveLength(1);
  expect(targetMenus[0].id).toBe(copied.id);
  expectMenuData(targetMenus[0], target);
  const sourceMenus = await menusForSlot(page, source);
  expect(sourceMenus).toHaveLength(1);
  expect(sourceMenus[0].id).toBe(original.id);
  expectMenuData(sourceMenus[0], source);
});

test('MH-106: employee edits a reused menu without changing the original', async ({ page, menuSlots }) => {
  const { source, target, offset } = menuSlots;
  const original = await seedMenu(page, source);
  let dialog = await openMenu(page, target, offset);
  const copied = await reuseMenu(page, dialog, original);
  expect(copied.id).not.toBe(original.id);
  await expectSavedMenu(dialog);

  await savedMenu(dialog).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Edit the menu', exact: true })).toBeVisible();
  await expectFormatting(menuEditor(dialog));
  await selectEditorText(menuEditor(dialog), 'Vegetarian option');
  await page.keyboard.insertText('Vegan option');
  await dialog.getByLabel('Price (€, optional)', { exact: true }).fill(String(NEW_PRICE));
  const updated = await saveMenu(page, dialog, { id: copied.id });
  expect(updated.id).toBe(copied.id);
  expectMenuData(updated, target, EDITED, NEW_PRICE);
  await expectSavedMenu(dialog, 'Vegan option', NEW_PRICE);

  dialog = await openMenu(page, target, offset);
  await expectSavedMenu(dialog, 'Vegan option', NEW_PRICE);
  const targetMenus = await menusForSlot(page, target);
  expect(targetMenus).toHaveLength(1);
  expect(targetMenus[0].id).toBe(copied.id);
  expectMenuData(targetMenus[0], target, EDITED, NEW_PRICE);

  dialog = await openMenu(page, source, offset);
  await expectSavedMenu(dialog);
  const sourceMenus = await menusForSlot(page, source);
  expect(sourceMenus).toHaveLength(1);
  expect(sourceMenus[0].id).toBe(original.id);
  expectMenuData(sourceMenus[0], source);
});
