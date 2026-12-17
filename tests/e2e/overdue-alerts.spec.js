import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const backendDir = resolve('backend');
const dbPath = resolve(backendDir, 'data/e2e.sqlite');


const fixtureScript = `
import { sequelize, models } from './src/db/index.js';
import { detectOverdueHikes } from './src/services/overdueDetectionService.js';

const [action, destination] = process.argv.slice(1);
const { User, Hike, HikeAlert, HikeEmailDelivery } = models;

try {
    await sequelize.authenticate();
    const hiker = await User.findOne({
        where: { email: 'hiker.demo@mountainhut.local', role: 'HIKER' }
    });
    if (!hiker) throw new Error('E2E demo hiker is missing');

    if (action === 'seed') {
        const now = new Date();
        const expectedReturnTime = new Date(now.getTime() - 125 * 60_000);
        const hike = await Hike.create({
            hikerId: hiker.id,
            destination,
            departureTime: new Date(now.getTime() - 240 * 60_000),
            expectedReturnTime,
            status: 'ONGOING'
        });

        // Generate the real alert without waiting for a scheduler interval.
        await detectOverdueHikes(now);
        const alert = await HikeAlert.findOne({
            where: { hikeId: hike.id, level: 2 }
        });
        if (!alert) throw new Error('Overdue detection did not generate the alert');

        console.log(JSON.stringify({
            id: 'overdue-' + alert.id,
            hikeId: hike.id,
            hikerName: hiker.firstName + ' ' + hiker.lastName,
            destination,
            expectedReturnTime: expectedReturnTime.toISOString()
        }));
    } else if (action === 'cleanup') {
        // Delete only the uniquely named fixture and its dependent records.
        await sequelize.transaction(async transaction => {
            const hikes = await Hike.findAll({
                where: { hikerId: hiker.id, destination }, transaction
            });
            for (const hike of hikes) {
                await HikeEmailDelivery.destroy({ where: { hikeId: hike.id }, transaction });
                await HikeAlert.destroy({ where: { hikeId: hike.id }, transaction });
                await hike.destroy({ transaction });
            }
        });
    } else {
        throw new Error('Unknown fixture action: ' + action);
    }
} finally {
    await sequelize.close();
}
`;

async function runFixture(action, destination) {
    // Fail rather than accidentally create an unprepared database.
    await access(dbPath);
    const { stdout } = await execFileAsync(process.execPath, [
        '--input-type=module', '--eval', fixtureScript, '--', action, destination
    ], {
        cwd: backendDir,
        env: { ...process.env, DB_PATH: dbPath },
        timeout: 20_000
    });
    return action === 'seed' ? JSON.parse(stdout.trim()) : undefined;
}

const staffAccounts = [
    {
        role: 'EMPLOYEE',
        email: 'employee.demo@mountainhut.local',
        password: process.env.SEED_EMPLOYEE_PASSWORD || 'DemoEmployee123'
    },
    {
        role: 'WARDEN',
        email: 'warden.demo@mountainhut.local',
        password: process.env.SEED_WARDEN_PASSWORD || 'DemoWarden123'
    }
];

async function loginAsStaff(page, account) {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(account.email);
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page).toHaveURL('/');
    await expect(page.locator('.nav-role')).toHaveText(account.role);
}

function isAlertList(response) {
    return response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/hike-alerts';
}

async function expectAcknowledged(response, alertId) {
    expect(response.status()).toBe(200);
    const notifications = await response.json();
    expect(Array.isArray(notifications)).toBe(true);
    expect(notifications.some(alert => alert.id === alertId)).toBe(false);
}

test.describe('MH-206 - Overdue hike alert pop-up', () => {
    for (const account of staffAccounts) {
        test(`${account.role.toLowerCase()} can view and acknowledge an overdue alert`, async ({ page }) => {
            test.setTimeout(75_000);
            const destination = `MH-206 ${account.role} ${randomUUID()}`;

            try {
                const fixture = await runFixture('seed', destination);
                await loginAsStaff(page, account);

                // Verify the actual global popup on the home page, not just
                // the overdue card inside the Active hikes page.
                const popup = page.locator('.staff-alert-popup');
                await expect(popup).toBeVisible({ timeout: 15_000 });
                await expect(popup).toHaveCSS('position', 'fixed');
                await expect(popup.getByRole('heading', { name: 'Overdue hiker', exact: true })).toBeVisible();
                await expect(popup.getByText(fixture.hikerName, { exact: true })).toBeVisible();
                await expect(popup.getByText(fixture.destination, { exact: true })).toBeVisible();
                await expect(popup.getByText('Expected return', { exact: true })).toBeVisible();

                const formattedReturn = await page.evaluate(value =>
                    new Date(value).toLocaleString('en-GB', {
                        day: 'numeric', month: 'short', year: 'numeric',
                        hour: '2-digit', minute: '2-digit'
                    }), fixture.expectedReturnTime);
                await expect(popup.getByText(formattedReturn, { exact: true })).toBeVisible();
                await expect(popup.locator('.staff-alert-overdue strong')).toHaveText(/^2 h \d+ min$/);
                await expect(popup.getByText('2-hour alert threshold', { exact: true })).toBeVisible();

                // The popup is global and stays open when navigating through
                // its own link (not the duplicate link in the navigation bar).
                await popup.getByRole('link', { name: 'Active hikes' }).click();
                await expect(page).toHaveURL('/staff/hikes/active');
                await expect(page.getByRole('heading', { name: 'Active hikes', exact: true })).toBeVisible();
                const hikeCard = page.locator('.active-hike-card').filter({ hasText: fixture.destination });
                await expect(hikeCard).toBeVisible();
                await expect(hikeCard.locator('.active-hike-status')).toHaveText('Overdue');
                await expect(popup).toBeVisible();

                // Check the real acknowledgement request and the UI update.
                const [ackResponse] = await Promise.all([
                    page.waitForResponse(response =>
                        response.request().method() === 'PATCH' &&
                        new URL(response.url()).pathname === `/api/hike-alerts/${fixture.id}/ack`
                    ),
                    popup.getByRole('button', { name: 'Acknowledge', exact: true }).click()
                ]);
                expect(ackResponse.status()).toBe(204);
                await expect(popup).toHaveCount(0);
                // Acknowledging a notification must not close the hike.
                await expect(hikeCard.locator('.active-hike-status')).toHaveText('Overdue');

                // Reload in the SAME session: the backend must remember the
                // dismissal, not simply hide the popup in local React state.
                const [afterReload] = await Promise.all([
                    page.waitForResponse(isAlertList, { timeout: 15_000 }),
                    page.reload()
                ]);
                await expectAcknowledged(afterReload, fixture.id);
                await expect(hikeCard).toBeVisible();
                await expect(popup).toHaveCount(0);

                // Verify the next real 10-second poll cannot reopen the alert.
                const nextPoll = await page.waitForResponse(isAlertList, { timeout: 20_000 });
                await expectAcknowledged(nextPoll, fixture.id);
                await expect(popup).toHaveCount(0);
            } finally {
                await runFixture('cleanup', destination);
            }
        });
    }
});
