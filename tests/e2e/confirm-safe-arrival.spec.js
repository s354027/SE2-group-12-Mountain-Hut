import { test, expect } from "./fixtures.js";

const HOUR = 60 * 60 * 1000;

async function registerHiker(page) {
    await page.goto("/register");
    await page.getByLabel("Name *", { exact: true }).fill("Safe Arrival");
    await page.getByLabel("Last name *", { exact: true }).fill("Hiker");
    await page.getByLabel("Email *", { exact: true })
        .fill(`safe.arrival.${Date.now()}@mountainhut.local`);
    await page.getByLabel("Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Confirm Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Phone number *", { exact: true }).fill("3331234567");
    await page.getByRole("button", { name: "Register" }).click();

    await expect(page).toHaveURL("/");
}

async function createHike(page, destination) {
    const response = await page.request.post("/api/hikes", {
        data: {
            destination,
            route: "Via the test trail",
            waypoints: [],
            departureTime: new Date(Date.now() + HOUR).toISOString(),
            expectedReturnTime: new Date(Date.now() + 6 * HOUR).toISOString(),
        },
    });

    expect(response.status()).toBe(201);
    return response.json();
}

async function loginAsEmployee(page) {
    await page.goto("/login");
    await page.getByLabel("Email").fill("employee.demo@mountainhut.local");
    await page.getByLabel("Password", { exact: true }).fill("DemoEmployee123");
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL("/");
}

test.describe("Confirm safe arrival", () => {
    let hikeId;
    let destination;

    test.beforeEach(async ({ page }) => {
        hikeId = undefined;
        await registerHiker(page);

        destination = `Safe arrival test ${Date.now()}`;
        const hike = await createHike(page, destination);
        hikeId = hike.id;

        await page.goto("/hikes");
        await expect(page.getByRole("heading", {
            name: "My hikes",
            exact: true,
        })).toBeVisible();
    });

    test.afterEach(async ({ page }) => {
        if (!hikeId) return;

        const hikesResponse = await page.request.get("/api/hikes/mine");
        expect(hikesResponse.status()).toBe(200);
        const hikes = await hikesResponse.json();
        const hike = hikes.find((item) => item.id === hikeId);

        if (hike?.status === "ONGOING") {
            const closeResponse = await page.request.patch(
                `/api/hikes/${hikeId}/close`
            );
            expect(closeResponse.status()).toBe(200);
        }
    });

    test("hiker can cancel the confirmation without completing the hike", async ({ page }) => {
        const card = page.locator(".my-hike-card").filter({
            has: page.getByRole("heading", { name: destination, exact: true }),
        });

        await card.getByRole("button", { name: "Confirm safe arrival" }).click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(
            "Have you safely returned from this hike?"
        );
        await expect(dialog).toContainText(destination);

        await dialog.getByRole("button", { name: "Cancel" }).click();

        await expect(dialog).toBeHidden();
        await expect(card.locator(".my-hike-status")).toHaveText("Ongoing");
        await expect(card.getByRole("button", {
            name: "Confirm safe arrival",
        })).toBeVisible();

        const hikesResponse = await page.request.get("/api/hikes/mine");
        expect(hikesResponse.status()).toBe(200);
        const hikes = await hikesResponse.json();
        expect(hikes.find((hike) => hike.id === hikeId).status).toBe("ONGOING");
    });

    test("hiker can close the confirmation dialog with Escape", async ({ page }) => {
        const card = page.locator(".my-hike-card").filter({
            has: page.getByRole("heading", { name: destination, exact: true }),
        });
        await card.getByRole("button", { name: "Confirm safe arrival" }).click();

        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");

        await expect(dialog).toBeHidden();
        await expect(card.locator(".my-hike-status")).toHaveText("Ongoing");
        await expect(card.getByRole("button", {
            name: "Confirm safe arrival",
        })).toBeVisible();

        const hikesResponse = await page.request.get("/api/hikes/mine");
        expect(hikesResponse.status()).toBe(200);
        const hikes = await hikesResponse.json();
        expect(hikes.find((hike) => hike.id === hikeId).status).toBe("ONGOING");
    });

    test("hiker can retry after the safe-arrival request fails", async ({ page }) => {
        let failFirstRequest = true;
        await page.route(`**/api/hikes/${hikeId}/close`, async (route) => {
            if (failFirstRequest) {
                failFirstRequest = false;
                await route.fulfill({
                    status: 503,
                    contentType: "application/json",
                    body: JSON.stringify({
                        error: "Temporary safe-arrival failure",
                    }),
                });
                return;
            }

            await route.continue();
        });

        const card = page.locator(".my-hike-card").filter({
            has: page.getByRole("heading", { name: destination, exact: true }),
        });
        await card.getByRole("button", { name: "Confirm safe arrival" }).click();

        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", { name: "Confirm arrival" }).click();

        await expect(dialog.getByRole("alert"))
            .toHaveText("Temporary safe-arrival failure");
        await expect(dialog).toBeVisible();
        await expect(card.locator(".my-hike-status")).toHaveText("Ongoing");

        const hikesResponse = await page.request.get("/api/hikes/mine");
        expect(hikesResponse.status()).toBe(200);
        const hikesAfterFailure = await hikesResponse.json();
        expect(hikesAfterFailure.find((hike) => hike.id === hikeId).status)
            .toBe("ONGOING");

        await dialog.getByRole("button", { name: "Confirm arrival" }).click();

        await expect(dialog).toBeHidden();
        await expect(card.locator(".my-hike-status")).toHaveText("Returned");

        const retryResponse = await page.request.get("/api/hikes/mine");
        expect(retryResponse.status()).toBe(200);
        const hikesAfterRetry = await retryResponse.json();
        expect(hikesAfterRetry.find((hike) => hike.id === hikeId).status)
            .toBe("RETURNED");
    });

    test("hiker confirmation removes the hike from the staff active-hikes view", async ({
        page, browser, baseURL,
    }) => {
        const staffPage = await browser.newPage({ baseURL });

        try {
            await loginAsEmployee(staffPage);
            await staffPage.goto("/staff/hikes/active");
            await expect(staffPage.locator(".active-hikes-count"))
                .toHaveText("3 hikes");

            const staffHike = staffPage.locator(".active-hike-card").filter({
                hasText: destination,
            });
            if (await staffHike.count() === 0) {
                await staffPage.getByRole("button", { name: "Next page" }).click();
            }
            await expect(staffHike).toBeVisible();

            const card = page.locator(".my-hike-card").filter({
                has: page.getByRole("heading", { name: destination, exact: true }),
            });
            await card.getByRole("button", { name: "Confirm safe arrival" }).click();

            const dialog = page.getByRole("dialog");
            await expect(dialog).toBeVisible();
            await dialog.getByRole("button", { name: "Confirm arrival" }).click();

            await expect(dialog).toBeHidden();
            await expect(card.locator(".my-hike-status")).toHaveText("Returned");
            await expect(card.getByRole("button", {
                name: "Confirm safe arrival",
            })).toHaveCount(0);

            await staffPage.reload();
            await expect(staffPage.locator(".active-hikes-count"))
                .toHaveText("2 hikes");
            await expect(staffPage.locator(".active-hike-card").filter({
                hasText: destination,
            })).toHaveCount(0);

            const hikesResponse = await page.request.get("/api/hikes/mine");
            expect(hikesResponse.status()).toBe(200);
            const hikes = await hikesResponse.json();
            expect(hikes.find((hike) => hike.id === hikeId).status)
                .toBe("RETURNED");
        } finally {
            await staffPage.close();
        }
    });
});