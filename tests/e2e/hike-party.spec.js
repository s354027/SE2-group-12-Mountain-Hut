import { test, expect } from "./fixtures.js";
import { randomUUID } from "node:crypto";

const HOUR = 60 * 60 * 1000;
const staffAccounts = [
    { role: "employee", email: "employee.demo@mountainhut.local", password: "DemoEmployee123" },
    { role: "warden", email: "warden.demo@mountainhut.local", password: "DemoWarden123" },
];

function localDateTime(hoursFromNow) {
    const date = new Date(Date.now() + hoursFromNow * HOUR);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
}

async function registerHiker(page, suffix) {
    await page.goto("/register");
    await page.getByLabel("Name *", { exact: true }).fill("Party");
    await page.getByLabel("Last name *", { exact: true }).fill("Tester");
    await page.getByLabel("Email *", { exact: true })
        .fill(`hike.party.${suffix}@mountainhut.local`);
    await page.getByLabel("Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Confirm Password *", { exact: true }).fill("Test123");
    await page.getByLabel("Phone number *", { exact: true }).fill("3330000000");
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await expect(page).toHaveURL("/");
}

async function loginAsStaff(page, account) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page).toHaveURL("/");
}

async function expectPartialParty(card) {
    const party = card.locator(".hike-party-summary");
    await expect(party.getByRole("heading", { name: "Party", exact: true })).toBeVisible();
    await expect(party.getByText("5 people (including the registering hiker)", { exact: true }))
        .toBeVisible();
    const members = party.getByRole("listitem");
    await expect(members).toHaveCount(2);
    await expect(members.nth(0).getByText("Alice Rossi", { exact: true })).toBeVisible();
    await expect(members.nth(0).getByRole("link", { name: "3331234567" })).toBeVisible();
    await expect(members.nth(0).getByRole("link", { name: "3331234567" }))
        .toHaveAttribute("href", "tel:3331234567");
    await expect(members.nth(1).getByText("Marco Bianchi", { exact: true })).toBeVisible();
    await expect(members.nth(1).getByRole("link")).toHaveCount(0);
    await expect(party.getByText("2 people not named", { exact: true })).toBeVisible();
}

// Only the freshly registered hiker's test hike is cancelled. API calls here
// are teardown only; both registration and staff verification use the UI.
async function cleanupHike(page, destination) {
    const response = await page.request.get("/api/hikes/mine");
    expect(response.status()).toBe(200);
    const hikes = await response.json();
    for (const hike of hikes) {
        if (hike.destination === destination && hike.status === "ONGOING") {
            const cancelled = await page.request.patch(`/api/hikes/${hike.id}/cancel`);
            expect(cancelled.status(), await cancelled.text()).toBe(200);
        }
    }
}

test.describe("MH-194 - Register a hike with a partial party", () => {
    for (const account of staffAccounts) {
        test(`hiker registers a partial party and ${account.role} sees its members`, async ({
            page, browser, baseURL
        }) => {
            const suffix = randomUUID();
            const destination = `Monte Granero - MH-194 ${suffix}`;
            const staffPage = await browser.newPage({ baseURL });
            let registered = false;

            try {
                await registerHiker(page, suffix);
                registered = true;

                await page.getByRole("navigation", { name: "Main navigation" })
                    .getByRole("link", { name: "My hikes" }).click();
                await expect(page).toHaveURL("/hikes");
                await page.getByRole("link", { name: "Register a hike" }).click();
                await expect(page).toHaveURL("/hikes/new");

                // Five people in total: the hiker, two known members and two unnamed people.
                await page.getByLabel("Destination *").fill(destination);
                await page.getByLabel("Planned departure *").fill(localDateTime(2));
                await page.getByLabel("Expected return *").fill(localDateTime(8));
                await page.getByLabel("Party size (including you)").fill("5");

                await page.getByRole("button", { name: "Add party member" }).click();
                await page.getByLabel("Party member 1 first name").fill("Alice");
                await page.getByLabel("Party member 1 last name").fill("Rossi");
                await page.getByLabel("Party member 1 phone").fill("3331234567");

                await page.getByRole("button", { name: "Add party member" }).click();
                await page.getByLabel("Party member 2 first name").fill("Marco");
                await page.getByLabel("Party member 2 last name").fill("Bianchi");

                await page.getByRole("button", { name: "Register hike", exact: true }).click();
                await expect(page).toHaveURL("/hikes");

                const hikerCard = page.locator(".my-hike-card").filter({
                    has: page.getByRole("heading", { name: destination, exact: true })
                });
                await expect(hikerCard).toBeVisible();
                await expectPartialParty(hikerCard);

                // Use a separate browser context so the hiker and staff sessions stay isolated.
                await loginAsStaff(staffPage, account);
                await staffPage.getByRole("navigation", { name: "Main navigation" })
                    .getByRole("link", { name: "Active hikes" }).click();
                await expect(staffPage).toHaveURL("/staff/hikes/active");
                await expect(staffPage.getByRole("heading", { name: "Active hikes", exact: true }))
                    .toBeVisible();
                await staffPage.getByRole("group", { name: "Filter hikes by status" })
                    .getByRole("button", { name: /^Planned(?: \(\d+\))?$/ }).click();

                const staffCard = staffPage.locator(".active-hike-card").filter({
                    has: staffPage.getByText(destination, { exact: true })
                });
                await expect(staffCard).toBeVisible();
                await expect(staffCard.getByRole("heading", { name: "Party Tester", exact: true }))
                    .toBeVisible();
                await expect(staffCard.locator(".active-hike-status")).toHaveText("Planned");
                await expectPartialParty(staffCard);
            } finally {
                try {
                    if (registered) await cleanupHike(page, destination);
                } finally {
                    await staffPage.close();
                }
            }
        });
    }
});
