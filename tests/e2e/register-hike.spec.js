import { test, expect } from "./fixtures.js";

const HOUR = 60 * 60 * 1000;
const OVERLAP_ERROR = "You already have a hike scheduled during this time";

let hikerCounter = 0;

async function login(page, email, password) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL("/");
}

// Registers a fresh hiker with no hikes, so the new hikes can't overlap
// the ongoing ones seeded for the demo hiker.
async function registerHiker(page) {
    hikerCounter += 1;

    await page.goto("/register");
    await page.getByLabel("Name *", { exact: true }).fill("Register");
    await page.getByLabel("Last name *", { exact: true }).fill("Hiker");
    await page.getByLabel("Email *", { exact: true })
        .fill(`register.hike.${Date.now()}.${hikerCounter}@mountainhut.local`);
    await page.getByLabel("Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Confirm Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Phone number *", { exact: true }).fill("3331234567");
    await page.getByRole("button", { name: "Register" }).click();

    await expect(page).toHaveURL("/");
}

// A whole-minute instant `hoursFromNow` hours from now, both as the value of a
// datetime-local input and as the ISO string the page sends to the API.
function hikeTime(hoursFromNow) {
    const date = new Date(Date.now() + hoursFromNow * HOUR);
    date.setSeconds(0, 0);

    const pad = (value) => String(value).padStart(2, "0");
    const local = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;

    return { local, iso: date.toISOString() };
}

async function fillHikeForm(page, { destination, route, waypoints, departure, expectedReturn }) {
    if (destination !== undefined) {
        await page.getByLabel("Destination *").fill(destination);
    }
    if (route !== undefined) {
        await page.getByLabel("Route", { exact: true }).fill(route);
    }
    if (waypoints !== undefined) {
        await page.getByLabel("Intermediate passage points").fill(waypoints);
    }
    if (departure !== undefined) {
        await page.getByLabel("Planned departure *").fill(departure);
    }
    if (expectedReturn !== undefined) {
        await page.getByLabel("Expected return *").fill(expectedReturn);
    }
}

async function submitHike(page) {
    await page.getByRole("button", { name: "Register hike" }).click();
}

async function myHikes(page) {
    const response = await page.request.get("/api/hikes/mine");
    expect(response.status()).toBe(200);
    return response.json();
}

// Closes every hike left ongoing by the test, so the active hikes seen by
// staff in other specs (MH-21) stay as seeded.
async function closeMyHikes(page) {
    const response = await page.request.get("/api/hikes/mine");
    if (!response.ok()) return;

    for (const hike of await response.json()) {
        if (hike.status === "ONGOING") {
            await page.request.patch(`/api/hikes/${hike.id}/close`);
        }
    }
}

function hikeCard(page, destination) {
    return page.locator(".my-hike-card").filter({
        has: page.getByRole("heading", { name: destination, exact: true })
    });
}

test.describe("MH-20 - Register a hike", () => {

    test.describe("as a hiker", () => {

        test.beforeEach(async ({ page }) => {
            await registerHiker(page);
        });

        test.afterEach(async ({ page }) => {
            await closeMyHikes(page);
        });

        // Full registration through the UI, reaching the form from the navigation.
        test("hiker registers a planned hike with route and intermediate points", async ({ page }) => {
            const departure = hikeTime(2);
            const expectedReturn = hikeTime(8);

            await page.getByRole("navigation", { name: "Main navigation" })
                .getByRole("link", { name: "My hikes" }).click();
            await expect(page).toHaveURL("/hikes");
            await expect(page.getByRole("heading", { name: "No hikes registered yet." }))
                .toBeVisible();

            await page.getByRole("link", { name: "Register a hike" }).click();
            await expect(page).toHaveURL("/hikes/new");
            await expect(page.getByRole("heading", { name: "Hike Registration" }))
                .toBeVisible();

            await fillHikeForm(page, {
                destination: "Monte Granero",
                route: "via the Granero lake",
                waypoints: "Rifugio Barbara Lowrie\nColle Manzol",
                departure: departure.local,
                expectedReturn: expectedReturn.local,
            });
            await submitHike(page);

            await expect(page).toHaveURL("/hikes");

            const card = hikeCard(page, "Monte Granero");
            await expect(card).toBeVisible();
            await expect(card.locator(".my-hike-status")).toHaveText("Planned");
            await expect(card.getByText("via the Granero lake", { exact: true })).toBeVisible();
            await expect(card.getByRole("listitem")).toHaveText([
                "Rifugio Barbara Lowrie",
                "Colle Manzol",
            ]);
            await expect(card.locator("time").first())
                .toHaveAttribute("datetime", departure.iso);
            await expect(card.locator("time").last())
                .toHaveAttribute("datetime", expectedReturn.iso);

            const [saved] = await myHikes(page);
            expect(saved).toMatchObject({
                destination: "Monte Granero",
                route: "via the Granero lake",
                waypoints: ["Rifugio Barbara Lowrie", "Colle Manzol"],
                departureTime: departure.iso,
                expectedReturnTime: expectedReturn.iso,
                status: "ONGOING",
            });
        });

        // The hiker can pick one of the predefined (popular) hikes.
        test("hiker registers one of the predefined hikes", async ({ page }) => {
            await page.goto("/hikes/new");

            await page.getByLabel("Choose a predefined hike")
                .selectOption({ label: "Rifugio Quintino Sella" });

            await expect(page.getByLabel("Destination *")).toHaveValue("Rifugio Quintino Sella");
            await expect(page.getByLabel("Route", { exact: true })).toHaveValue("via the Chiaretto lake");
            await expect(page.getByLabel("Intermediate passage points")).toHaveValue("Viso Mozzo");

            await fillHikeForm(page, {
                departure: hikeTime(1).local,
                expectedReturn: hikeTime(7).local,
            });
            await submitHike(page);

            await expect(page).toHaveURL("/hikes");

            const card = hikeCard(page, "Rifugio Quintino Sella");
            await expect(card.getByText("via the Chiaretto lake", { exact: true })).toBeVisible();
            await expect(card.getByRole("listitem")).toHaveText(["Viso Mozzo"]);
        });

        // Route and intermediate points are optional.
        test("hiker registers a hike with only the required information", async ({ page }) => {
            await page.goto("/hikes/new");

            await fillHikeForm(page, {
                destination: "Punta Gnifetti",
                departure: hikeTime(3).local,
                expectedReturn: hikeTime(10).local,
            });
            await submitHike(page);

            await expect(page).toHaveURL("/hikes");

            const card = hikeCard(page, "Punta Gnifetti");
            await expect(card).toBeVisible();
            await expect(card.getByRole("heading", { name: "Planned route" })).toHaveCount(0);
            await expect(card.getByRole("heading", { name: "Waypoints" })).toHaveCount(0);

            const [saved] = await myHikes(page);
            expect(saved).toMatchObject({ route: null, waypoints: [] });
        });

        // A hiker cannot register two overlapping hikes: the latest is rejected.
        test("hiker cannot register a hike overlapping an already registered one", async ({ page }) => {
            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Monte Viso",
                departure: hikeTime(2).local,
                expectedReturn: hikeTime(8).local,
            });
            await submitHike(page);
            await expect(page).toHaveURL("/hikes");

            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Rocciamelone",
                departure: hikeTime(5).local,
                expectedReturn: hikeTime(12).local,
            });
            await submitHike(page);

            await expect(page.getByRole("alert")).toHaveText(OVERLAP_ERROR);
            await expect(page).toHaveURL("/hikes/new");

            await page.goto("/hikes");
            await expect(page.locator(".my-hike-card")).toHaveCount(1);
            await expect(hikeCard(page, "Monte Viso")).toBeVisible();
            await expect(hikeCard(page, "Rocciamelone")).toHaveCount(0);
        });

        // Back-to-back hikes don't overlap and are both accepted.
        test("hiker can register a hike starting exactly when the previous one ends", async ({ page }) => {
            const contiguous = hikeTime(6);

            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Monte Viso",
                departure: hikeTime(2).local,
                expectedReturn: contiguous.local,
            });
            await submitHike(page);
            await expect(page).toHaveURL("/hikes");

            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Rocciamelone",
                departure: contiguous.local,
                expectedReturn: hikeTime(12).local,
            });
            await submitHike(page);

            await expect(page).toHaveURL("/hikes");
            await expect(page.locator(".my-hike-card")).toHaveCount(2);
            await expect(hikeCard(page, "Monte Viso")).toBeVisible();
            await expect(hikeCard(page, "Rocciamelone")).toBeVisible();
        });

        test("hiker must provide a destination", async ({ page }) => {
            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "   ",
                departure: hikeTime(2).local,
                expectedReturn: hikeTime(8).local,
            });
            await submitHike(page);

            await expect(page.getByRole("alert")).toHaveText("Destination is required.");
            await expect(page).toHaveURL("/hikes/new");
            expect(await myHikes(page)).toEqual([]);
        });

        // The form doesn't let the hiker submit a departure in the past or a
        // return before the departure: the inputs' min blocks the submission.
        test("hiker cannot submit a departure in the past", async ({ page }) => {
            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Monte Viso",
                departure: hikeTime(-2).local,
                expectedReturn: hikeTime(4).local,
            });
            await submitHike(page);

            const departureInput = page.getByLabel("Planned departure *");
            expect(await departureInput.evaluate((input) => input.validity.rangeUnderflow))
                .toBe(true);
            await expect(page).toHaveURL("/hikes/new");
            expect(await myHikes(page)).toEqual([]);
        });

        test("hiker cannot submit an expected return before the departure", async ({ page }) => {
            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Monte Viso",
                departure: hikeTime(6).local,
                expectedReturn: hikeTime(3).local,
            });
            await submitHike(page);

            const returnInput = page.getByLabel("Expected return *");
            expect(await returnInput.evaluate((input) => input.validity.rangeUnderflow))
                .toBe(true);
            await expect(page).toHaveURL("/hikes/new");
            expect(await myHikes(page)).toEqual([]);
        });

        // The rules are enforced by the server too, not only by the form.
        test("the API rejects hikes that break the registration rules", async ({ page }) => {
            const pastDeparture = await page.request.post("/api/hikes", {
                data: {
                    destination: "Monte Viso",
                    departureTime: new Date(Date.now() - HOUR).toISOString(),
                    expectedReturnTime: new Date(Date.now() + 4 * HOUR).toISOString(),
                },
            });
            expect(pastDeparture.status()).toBe(400);
            expect(await pastDeparture.json())
                .toEqual({ error: "departureTime must be in the future" });

            const missingDestination = await page.request.post("/api/hikes", {
                data: {
                    departureTime: new Date(Date.now() + HOUR).toISOString(),
                    expectedReturnTime: new Date(Date.now() + 4 * HOUR).toISOString(),
                },
            });
            expect(missingDestination.status()).toBe(400);
            expect(await missingDestination.json())
                .toEqual({ error: "destination is required" });

            expect(await myHikes(page)).toEqual([]);
        });

        test("cancelling the registration goes back without creating a hike", async ({ page }) => {
            await page.goto("/hikes/new");
            await fillHikeForm(page, {
                destination: "Monte Viso",
                departure: hikeTime(2).local,
                expectedReturn: hikeTime(8).local,
            });

            await page.getByRole("button", { name: "Cancel" }).click();

            await expect(page).toHaveURL("/hikes");
            await expect(page.getByRole("heading", { name: "No hikes registered yet." }))
                .toBeVisible();
            expect(await myHikes(page)).toEqual([]);
        });
    });

    test.describe("access control", () => {

        test("unauthenticated users are sent to the login page", async ({ page }) => {
            await page.goto("/hikes/new");

            await expect(page).toHaveURL("/login");
        });

        test("staff cannot register hikes", async ({ page }) => {
            await login(page, "employee.demo@mountainhut.local", "DemoEmployee123");

            await expect(page.getByRole("navigation", { name: "Main navigation" })
                .getByRole("link", { name: "My hikes" })).toHaveCount(0);

            await page.goto("/hikes/new");
            await expect(page).toHaveURL("/");

            const response = await page.request.post("/api/hikes", {
                data: {
                    destination: "Monte Viso",
                    departureTime: new Date(Date.now() + HOUR).toISOString(),
                    expectedReturnTime: new Date(Date.now() + 4 * HOUR).toISOString(),
                },
            });
            expect(response.status()).toBe(403);
        });
    });
});
