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

// Registers a fresh hiker with no hikes, so new hikes cannot overlap
// the ongoing ones seeded for the demo hiker (MH-107).
async function registerHiker(page, name, lastName) {
    await page.goto("/register");

    await page.getByLabel("Name *", { exact: true }).fill(name);
    await page.getByLabel("Last name *", { exact: true }).fill(lastName);
    await page.getByLabel("Email *", { exact: true })
        .fill(`active.hiker.${Date.now()}@mountainhut.local`);
    await page.getByLabel("Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Confirm Password *", { exact: true })
        .fill("Test123");
    await page.getByLabel("Phone number *", { exact: true })
        .fill("3331234567");

    await page.getByRole("button", { name: "Register" }).click();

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
            await registerHiker(hikerPage, "Mountain", "Hiker");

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
            // Use a hiker without ongoing hikes: the demo hiker's seeded
            // hikes would overlap the new one and be rejected with 409.
            await registerHiker(hikerPage, "Completed", "Hiker");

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

            // MH-156: overdue hikes are highlighted with their own badge and color.
            await expect(overdueHike).toHaveClass(/active-hike-card--overdue/);
            await expect(overdueHike.locator(".active-hike-status"))
                .toHaveText("Overdue");
            await expect(overdueHike.locator(".active-hike-overdue-by"))
                .toContainText("Overdue by");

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

// MH-156: planned hikes (not started yet) are told apart from the
// ones on the trail, and a hiker can cancel a hike before it starts.
test.describe("MH-156 - Different status on hikes", () => {
    const HOUR = 60 * 60 * 1000;

    async function createFutureHike(hikerPage, destination) {
        const response = await hikerPage.request.post("/api/hikes", {
            data: {
                destination,
                route: "Via the Chiaretto lake",
                waypoints: [],
                departureTime: new Date(Date.now() + 2 * HOUR).toISOString(),
                expectedReturnTime: new Date(Date.now() + 8 * HOUR).toISOString()
            }
        });
        expect(response.status(), await response.text()).toBe(201);
        return response.json();
    }

    // Leaves no planned hike behind, whatever happened in the test.
    async function cancelIfStillOngoing(hikerPage, hikeId) {
        if (!hikeId) return;
        const hikes = await (await hikerPage.request.get("/api/hikes/mine")).json();
        if (hikes.find((hike) => hike.id === hikeId)?.status === "ONGOING") {
            const response = await hikerPage.request.patch(`/api/hikes/${hikeId}/cancel`);
            expect(response.status(), await response.text()).toBe(200);
        }
    }

    test("employee sees planned hikes separately from hikes on the trail", async ({
        page, browser, baseURL
    }) => {
        const hikerPage = await browser.newPage({ baseURL });
        let hikeId;

        try {
            await registerHiker(hikerPage, "Planned", "Hiker");
            hikeId = (await createFutureHike(hikerPage, "Monte Viso")).id;

            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");
            await expect(page.locator(".active-hikes-count")).toHaveText("3 hikes");

            const filters = page.getByRole("group", { name: "Filter hikes by status" });
            await expect(filters.getByRole("button", { name: "Planned (1)" })).toBeVisible();
            await expect(filters.getByRole("button", { name: "On the trail (2)" })).toBeVisible();

            // Hikes already started come first, in green, with their badge.
            const seeded = page.locator(".active-hike-card").filter({ hasText: "Rifugio Vittorio Sella" });
            await expect(seeded).toHaveClass(/active-hike-card--on-trail/);
            await expect(seeded.locator(".active-hike-status")).toHaveText("On the trail");

            await filters.getByRole("button", { name: "Planned (1)" }).click();
            await expect(page.locator(".active-hikes-count")).toHaveText("1 hike");

            const planned = page.locator(".active-hike-card");
            await expect(planned).toHaveCount(1);
            await expect(planned).toHaveClass(/active-hike-card--planned/);
            await expect(planned.getByRole("heading", { name: "Planned Hiker" })).toBeVisible();
            await expect(planned.locator(".active-hike-status")).toHaveText("Planned");
            await expect(planned.getByText("Monte Viso", { exact: true })).toBeVisible();
        } finally {
            try {
                await cancelIfStillOngoing(hikerPage, hikeId);
            } finally {
                await hikerPage.close();
            }
        }
    });

    test("hiker cancels a hike that has not started and staff no longer see it", async ({
        page, browser, baseURL
    }) => {
        const hikerPage = await browser.newPage({ baseURL });
        let hikeId;

        try {
            await registerHiker(hikerPage, "Cancelling", "Hiker");
            hikeId = (await createFutureHike(hikerPage, "Punta Gnifetti")).id;

            await hikerPage.goto("/hikes");
            const card = hikerPage.locator(".my-hike-card").filter({
                has: hikerPage.getByRole("heading", { name: "Punta Gnifetti", exact: true })
            });
            await expect(card.locator(".my-hike-status")).toHaveText("Planned");
            // Before departure the hike can only be cancelled, not confirmed as returned.
            await expect(card.getByRole("button", { name: "Confirm safe arrival" })).toHaveCount(0);

            await card.getByRole("button", { name: "Cancel hike" }).click();
            const dialog = hikerPage.getByRole("dialog");
            await expect(dialog).toBeVisible();
            await expect(dialog).toContainText("Cancel this hike?");
            await expect(dialog).toContainText("Punta Gnifetti");

            // Changing their mind keeps the hike.
            await dialog.getByRole("button", { name: "Keep hike" }).click();
            await expect(dialog).toBeHidden();
            await expect(card.locator(".my-hike-status")).toHaveText("Planned");

            await card.getByRole("button", { name: "Cancel hike" }).click();
            const responsePromise = hikerPage.waitForResponse((response) =>
                response.url().endsWith(`/api/hikes/${hikeId}/cancel`));
            await dialog.getByRole("button", { name: "Cancel hike" }).click();
            expect((await responsePromise).status()).toBe(200);

            await expect(dialog).toBeHidden();
            await expect(card.locator(".my-hike-status")).toHaveText("Cancelled");
            await expect(card.getByRole("button")).toHaveCount(0);

            // The cancellation is persisted.
            await hikerPage.reload();
            await expect(card.locator(".my-hike-status")).toHaveText("Cancelled");

            // Staff only see the seeded hikes again.
            await loginAsEmployee(page);
            await page.goto("/staff/hikes/active");
            await expect(page.locator(".active-hikes-count")).toHaveText("2 hikes");
            await expect(page.locator(".active-hike-card").filter({ hasText: "Punta Gnifetti" }))
                .toHaveCount(0);
            await expect(page.getByRole("button", { name: "Planned", exact: true })).toBeVisible();
        } finally {
            try {
                await cancelIfStillOngoing(hikerPage, hikeId);
            } finally {
                await hikerPage.close();
            }
        }
    });

    test("a hike that has already started cannot be cancelled", async ({ browser, baseURL }) => {
        const hikerPage = await browser.newPage({ baseURL });

        try {
            // The demo hiker's seeded hikes departed in the past.
            await hikerPage.goto("/login");
            await hikerPage.getByLabel("Email").fill("hiker.demo@mountainhut.local");
            await hikerPage.getByLabel("Password", { exact: true }).fill("DemoHiker123");
            await hikerPage.getByRole("button", { name: "Login" }).click();
            await expect(hikerPage).toHaveURL("/");

            await hikerPage.goto("/hikes");
            const card = hikerPage.locator(".my-hike-card").filter({
                has: hikerPage.getByRole("heading", { name: "Rifugio Vittorio Sella", exact: true })
            });
            await expect(card.locator(".my-hike-status")).toHaveText("Ongoing");
            await expect(card.getByRole("button", { name: "Cancel hike" })).toHaveCount(0);
            await expect(card.getByRole("button", { name: "Confirm safe arrival" })).toBeVisible();

            const hikes = await (await hikerPage.request.get("/api/hikes/mine")).json();
            const started = hikes.find((hike) => hike.destination === "Rifugio Vittorio Sella");
            const response = await hikerPage.request.patch(`/api/hikes/${started.id}/cancel`);
            expect(response.status()).toBe(409);
            expect((await response.json()).error)
                .toBe("Hike has already started: confirm your safe arrival instead");
        } finally {
            await hikerPage.close();
        }
    });
});
