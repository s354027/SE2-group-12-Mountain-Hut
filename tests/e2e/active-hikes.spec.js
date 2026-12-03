import { test, expect } from "./fixtures.js";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const requireBackend = createRequire(resolve("backend/package.json"));
const { Sequelize, QueryTypes } = requireBackend("sequelize");

async function loginAsEmployee(page) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(
        "employee.demo@mountainhut.local"
    );
    await page.getByLabel("Password", { exact: true }).fill(
        "DemoEmployee123"
    );
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL("/");
}

test.describe("MH-21 - View active hikes", () => {

    test("employee can view active hikes and their information", async ({ page }) => {
        await loginAsEmployee(page);

        await page.getByRole("navigation", {
            name: "Main navigation"
        }).getByRole("link", {
            name: "Active hikes"
        }).click();

        await expect(page).toHaveURL("/staff/hikes/active");

        await expect(page.getByRole("heading", {
            name: "Active hikes",
            exact: true
        })).toBeVisible();

        const hikes = page.locator(".active-hike-card");

        await expect(hikes).toHaveCount(2);

        const firstHike = hikes.filter({
            hasText: "Rifugio Vittorio Sella"
        });

        await expect(firstHike).toBeVisible();
        await expect(firstHike.getByRole("heading", {
            name: "Demo Hiker"
        })).toBeVisible();

        await expect(firstHike.getByText(
            "Rifugio Vittorio Sella", { exact: true }
        )).toBeVisible();

        await expect(firstHike.getByText(
            "Ceresole Reale - Lago Serrù - Rifugio Vittorio Sella",
            { exact: true }
        )).toBeVisible();

        await expect(firstHike.getByText(
            "Lago Serrù", { exact: true }
        )).toBeVisible();

        await expect(firstHike.getByText(
            "Colle del Nivolet", { exact: true }
        )).toBeVisible();

        await expect(firstHike.locator(
            ".active-hike-return time"
        )).toBeVisible();

        const secondHike = hikes.filter({
            hasText: "Rifugio Gastaldi"
        });

        await expect(secondHike).toBeVisible();
        await expect(secondHike.getByRole("heading", {
            name: "Demo Hiker"
        })).toBeVisible();

        await expect(secondHike.getByText(
            "Pian della Mussa - Lago delle Rocce - Rifugio Gastaldi",
            { exact: true }
        )).toBeVisible();

        await expect(secondHike.getByText(
            "Lago delle Rocce", { exact: true }
        )).toBeVisible();

        await expect(secondHike.locator(
            ".active-hike-return time"
        )).toBeVisible();
    });

    // Verifies that employees can monitor hikes registered by different hikers.
    test("employee can view hikes registered by different hikers", async ({
        page, browser, baseURL
    }) => {
        const hikerPage = await browser.newPage({ baseURL });
        let hikeId;

        try {
            // Register a second hiker.
            await hikerPage.goto("/register");

            await hikerPage.getByLabel("Name *", { exact: true })
                .fill("Mountain");

            await hikerPage.getByLabel("Last name *", { exact: true })
                .fill("Hiker");

            await hikerPage.getByLabel("Email *", { exact: true })
                .fill(`active.hiker.${Date.now()}@mountainhut.local`);

            await hikerPage.getByLabel("Password *", { exact: true })
                .fill("Test123");

            await hikerPage.getByLabel("Confirm Password *", { exact: true })
                .fill("Test123");

            await hikerPage.getByLabel("Phone number *", { exact: true })
                .fill("3331234567");

            await hikerPage.getByRole("button", { name: "Register" }).click();

            await expect(hikerPage).toHaveURL("/");

            // Prepare a new hike through the real backend.
            const departureTime = new Date(Date.now() + 60 * 60 * 1000);
            const expectedReturnTime = new Date(Date.now() + 24 * 60 * 60 * 1000);

            const response = await hikerPage.request.post("/api/hikes", {
                data: {
                    destination: "Monte Viso",
                    route: "Via the Chiaretto lake",
                    waypoints: [],
                    departureTime: departureTime.toISOString(),
                    expectedReturnTime: expectedReturnTime.toISOString()
                }
            });

            expect(response.status()).toBe(201);

            const createdHike = await response.json();
            hikeId = createdHike.id;

            // Access active hikes as an employee.
            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");

            await expect(page.locator(".active-hikes-count"))
                .toHaveText("3 hikes");

            const hikes = page.locator(".active-hike-card");

            // The original hiker is still visible.
            await expect(hikes.getByRole("heading", {
                name: "Demo Hiker",
                exact: true
            })).toHaveCount(2);

            // Access the remaining hike.
            await page.getByRole("button", { name: "Next page" }).click();

            const newHike = hikes.filter({
                hasText: "Monte Viso"
            });

            await expect(newHike).toBeVisible();

            await expect(newHike.getByRole("heading", {
                name: "Mountain Hiker"
            })).toBeVisible();

            await expect(newHike.getByText("Monte Viso", {
                exact: true
            })).toBeVisible();

            await expect(newHike.getByText("Via the Chiaretto lake", {
                exact: true
            })).toBeVisible();

            // Intermediate points are optional.
            await expect(newHike.locator(".active-hike-waypoints"))
                .toContainText("None specified.");

            // Verify the actual expected return time.
            const returnTime = newHike.locator(".active-hike-return time");

            await expect(returnTime).toHaveAttribute(
                "datetime",
                expectedReturnTime.toISOString()
            );

            const formattedReturn = await page.evaluate(
                (date) => new Date(date).toLocaleString("en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short"
                }),
                expectedReturnTime.toISOString()
            );

            await expect(returnTime).toHaveText(formattedReturn);

        } finally {
            // Close the created hike to avoid affecting subsequent tests.
            try {
                if (hikeId) {
                    await hikerPage.request.patch(`/api/hikes/${hikeId}/close`);
                }
            } finally {
                await hikerPage.close();
            }
        }
    });

    // Verifies that completed hikes are no longer displayed to employees.
    test("employee no longer sees a completed hike", async ({
        page, browser, baseURL
    }) => {
        const hikerPage = await browser.newPage({ baseURL });
        const destination = "Test completed hike";
        let hikeId;

        try {
            // Login as a hiker.
            await hikerPage.goto("/login");

            await hikerPage.getByLabel("Email")
                .fill("hiker.demo@mountainhut.local");

            await hikerPage.getByLabel("Password", { exact: true })
                .fill("DemoHiker123");

            await hikerPage.getByRole("button", { name: "Login" })
                .click();

            await expect(hikerPage).toHaveURL("/");

            // Register a new hike.
            const response = await hikerPage.request.post("/api/hikes", {
                data: {
                    destination,
                    route: "Test hiking route",
                    waypoints: [],
                    departureTime: new Date(
                        Date.now() + 60 * 60 * 1000
                    ).toISOString(),
                    expectedReturnTime: new Date(
                        Date.now() + 24 * 60 * 60 * 1000
                    ).toISOString()
                }
            });

            expect(response.status()).toBe(201);

            const createdHike = await response.json();
            hikeId = createdHike.id;

            // Verify that the new hike is initially visible.
            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");

            await expect(page.locator(".active-hikes-count"))
                .toHaveText("3 hikes");

            await page.getByRole("button", { name: "Next page" })
                .click();

            const hike = page.locator(".active-hike-card").filter({
                hasText: destination
            });

            await expect(hike).toBeVisible();

            // Confirm safe arrival.
            const closeResponse = await hikerPage.request.patch(
                `/api/hikes/${hikeId}/close`
            );

            expect(closeResponse.status()).toBe(200);
            hikeId = undefined;

            // Verify that the completed hike is no longer displayed.
            await page.reload();

            await expect(page.locator(".active-hikes-count"))
                .toHaveText("2 hikes");

            await expect(page.locator(".active-hike-card"))
                .toHaveCount(2);

            await expect(hike).toHaveCount(0);

            // Verify that the other active hikes remain visible.
            await expect(page.getByText("Rifugio Vittorio Sella", {
                exact: true
            })).toBeVisible();

            await expect(page.getByText("Rifugio Gastaldi", {
                exact: true
            })).toBeVisible();

        } finally {
            try {
                if (hikeId) {
                    await hikerPage.request.patch(
                        `/api/hikes/${hikeId}/close`
                    );
                }
            } finally {
                await hikerPage.close();
            }
        }
    });

    // Verifies the empty state when no hikers are currently on a hike.
    test("employee sees an empty state when there are no active hikes", async ({ page }) => {
        const db = new Sequelize({
            dialect: "sqlite",
            storage: resolve("backend/data/e2e.sqlite"),
            logging: false
        });

        let activeIds = [];

        try {
            // Temporarily close all ongoing hikes in the E2E database.
            await db.transaction(async (transaction) => {
                const activeHikes = await db.query(
                    "SELECT id FROM hikes WHERE status = 'ONGOING'",
                    {
                        type: QueryTypes.SELECT,
                        transaction
                    }
                );

                activeIds = activeHikes.map(hike => hike.id);

                await db.query(
                    "UPDATE hikes SET status = 'RETURNED' WHERE status = 'ONGOING'",
                    { transaction }
                );
            });

            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");

            await expect(page.getByRole("heading", {
                name: "Active hikes",
                exact: true
            })).toBeVisible();

            await expect(page.locator(".active-hikes-count"))
                .toHaveText("0 hikes");

            await expect(page.getByText(
                "There are no active hikes to display.",
                { exact: true }
            )).toBeVisible();

            await expect(page.locator(".active-hike-card"))
                .toHaveCount(0);

        } finally {
            try {
                // Restore only the hikes that were originally ongoing.
                if (activeIds.length > 0) {
                    await db.query(
                        "UPDATE hikes SET status = 'ONGOING' WHERE id IN (:ids)",
                        {
                            replacements: { ids: activeIds }
                        }
                    );
                }
            } finally {
                await db.close();
            }
        }
    });

    // Verifies that overdue hikes remain visible until safe arrival is confirmed.
    test("employee can still view an overdue hike", async ({ page }) => {
        const db = new Sequelize({
            dialect: "sqlite",
            storage: resolve("backend/data/e2e.sqlite"),
            logging: false
        });

        let originalHike;

        try {
            // Retrieve an existing ongoing hike.
            const hikes = await db.query(
                `SELECT id, departureTime, expectedReturnTime
                FROM hikes
                WHERE destination = :destination
                AND status = 'ONGOING'`,
                {
                    replacements: {
                        destination: "Rifugio Vittorio Sella"
                    },
                    type: QueryTypes.SELECT
                }
            );

            expect(hikes).toHaveLength(1);
            originalHike = hikes[0];

            const now = Date.now();

            const departureTime = new Date(
                now - 3 * 60 * 60 * 1000
            );

            const expectedReturnTime = new Date(
                now - 60 * 60 * 1000
            );

            // Simulate a hike whose expected return time has passed.
            await db.query(
                `UPDATE hikes
                SET departureTime = :departureTime,
                    expectedReturnTime = :expectedReturnTime
                WHERE id = :id`,
                {
                    replacements: {
                        departureTime,
                        expectedReturnTime,
                        id: originalHike.id
                    }
                }
            );

            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");

            await expect(page.locator(".active-hikes-count"))
                .toHaveText("2 hikes");

            const overdueHike = page.locator(".active-hike-card").filter({
                hasText: "Rifugio Vittorio Sella"
            });

            await expect(overdueHike).toBeVisible();

            await expect(overdueHike.getByRole("heading", {
                name: "Demo Hiker",
                exact: true
            })).toBeVisible();

            const returnTime = overdueHike.locator(
                ".active-hike-return time"
            );

            await expect(returnTime).toBeVisible();

            await expect(returnTime).toHaveAttribute(
                "datetime",
                expectedReturnTime.toISOString()
            );

            const displayedReturnTime = await returnTime.getAttribute("datetime");

            expect(new Date(displayedReturnTime).getTime())
                .toBeLessThan(now);

        } finally {
            try {
                // Restore the original hike dates.
                if (originalHike) {
                    await db.query(
                        `UPDATE hikes
                        SET departureTime = :departureTime,
                            expectedReturnTime = :expectedReturnTime
                        WHERE id = :id`,
                        {
                            replacements: originalHike
                        }
                    );
                }
            } finally {
                await db.close();
            }
        }
    });
});