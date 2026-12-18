import { test, expect } from "./fixtures.js";
import {
  dateInDays,
  login,
  readBookingFromDb,
  createBooking,
} from "./cancellation-helpers.js";

const EMPLOYEE = {
  email: "employee.demo@mountainhut.local",
  password: "DemoEmployee123",
};

const bookingData = {
  hiker: {
    mode: "EXISTING",
    id: 1,
  },
  date: dateInDays(1),
  startTime: "19:15",
  partySize: 2,
};

const hikerName = "Demo Hiker";

async function openDinnerSlot(page) {
  await page.goto("/staff/bookings");
  await page.getByLabel("Date").fill(bookingData.date);
  await page
    .locator("#staff-bookings-slot")
    .selectOption({ label: "19:00 – 21:00" });
  await expect(
    page.getByRole("heading", { name: hikerName, exact: true }),
  ).toBeVisible();
}

async function getBookingCard(page) {
  return page.locator("article.staff-booking-card").filter({
    has: page.getByRole("heading", { name: hikerName, exact: true }),
  });
}

test.describe("MH-13: As an employee I want to modify the details of a reservation", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, EMPLOYEE);
  });

  test("employee can change the party size", async ({ page }) => {
    const booking = await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });

    await dialog.getByLabel("Number of people").fill("3");
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/bookings/${booking.id}/staff`) &&
        response.request().method() === "PATCH",
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    expect((await responsePromise).status()).toBe(200);

    await expect(dialog).toHaveCount(0);
    await expect(card.getByText("3 guests", { exact: true })).toBeVisible();
    expect((await readBookingFromDb(booking.id)).numberOfPeople).toBe(3);
  });

  test("employee can change party requirements", async ({ page }) => {
    const booking = await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });

    await dialog.getByRole("button", { name: "Add requirement" }).click();
    await dialog.getByLabel("Requirement description").fill("Peanut allergy");
    await dialog.getByLabel("This is an allergy").check();
    await dialog.getByRole("button", { name: "Add requirement" }).click();

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/bookings/${booking.id}/staff`) &&
        response.request().method() === "PATCH",
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    expect((await responsePromise).status()).toBe(200);

    await expect(dialog).toHaveCount(0);
    await expect(card).toContainText("Peanut allergy");
    expect((await readBookingFromDb(booking.id)).dietaryRequirements).toEqual([
      { allergies: true, description: "Peanut allergy" },
    ]);
  });

  test("employee can edit an existing party requirement", async ({ page }) => {
    const booking = await createBooking(page.request, {
      ...bookingData,
      dietaryRequirements: [{ allergies: true, description: "Peanuts" }],
    });
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });

    await dialog
      .getByRole("button", { name: "Edit requirement: Peanuts" })
      .click();
    await dialog.getByLabel("Requirement description").fill("Vegetarian");
    await dialog.getByLabel("This is an allergy").uncheck();
    await dialog.getByRole("button", { name: "Save requirement" }).click();

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/bookings/${booking.id}/staff`) &&
        response.request().method() === "PATCH",
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    expect((await responsePromise).status()).toBe(200);

    await expect(dialog).toHaveCount(0);
    await expect(card).toContainText("Vegetarian");
    expect((await readBookingFromDb(booking.id)).dietaryRequirements).toEqual([
      { allergies: false, description: "Vegetarian" },
    ]);
  });

  test("employee can remove a party requirement", async ({ page }) => {
    const booking = await createBooking(page.request, {
      ...bookingData,
      dietaryRequirements: [{ allergies: true, description: "Peanuts" }],
    });
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });

    await dialog
      .getByRole("button", { name: "Remove requirement: Peanuts" })
      .click();
    await expect(
      dialog.getByText("No dietary requirements have been added."),
    ).toBeVisible();

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/bookings/${booking.id}/staff`) &&
        response.request().method() === "PATCH",
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    expect((await responsePromise).status()).toBe(200);

    await expect(dialog).toHaveCount(0);
    await expect(card.getByText("Party requirements")).toHaveCount(0);
    expect((await readBookingFromDb(booking.id)).dietaryRequirements).toEqual([]);
  });

  test("employee cannot save an invalid party size", async ({ page }) => {
    await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });

    await dialog.getByLabel("Number of people").fill("0");
    await dialog.locator("form").dispatchEvent("submit");

    await expect(dialog.getByRole("alert")).toHaveText(
      "Enter a valid number of people.",
    );
    await expect(dialog).toBeVisible();
  });

  test("failed party update keeps the modify dialog open", async ({ page }) => {
    await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    await page.route(/\/api\/bookings\/\d+\/staff$/, async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Unable to modify booking" }),
      });
    });

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });
    await dialog.getByLabel("Number of people").fill("3");

    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/bookings\/\d+\/staff$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await dialog.getByRole("button", { name: "Save changes" }).click();
    expect((await responsePromise).status()).toBe(500);

    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("alert")).toContainText(
      "Unable to modify booking",
    );
  });

  test("unchanged booking closes without sending a modification", async ({ page }) => {
    await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Modify booking / }).click();
    const dialog = page.getByRole("dialog", { name: "Modify booking" });
    await expect(
      dialog.getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();

    let staffPatchRequests = 0;
    page.on("request", (request) => {
      if (
        request.method() === "PATCH" &&
        /\/api\/bookings\/\d+\/staff$/.test(new URL(request.url()).pathname)
      ) {
        staffPatchRequests += 1;
      }
    });
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await expect(dialog).toHaveCount(0);
    expect(staffPatchRequests).toBe(0);
  });

  test("employee can reallocate tables", async ({ page }) => {
    const booking = await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Reassign tables / }).click();
    const dialog = page.getByRole("dialog", { name: "Reassign tables" });

    const enabledInputs = dialog.locator(
      'input[aria-label^="Seats assigned to table"]:enabled',
    );
    await expect(enabledInputs.first()).toBeVisible();

    let targetLabel = null;
    for (let index = 0; index < (await enabledInputs.count()); index += 1) {
      const input = enabledInputs.nth(index);
      if ((await input.inputValue()) === "0") {
        targetLabel = await input.getAttribute("aria-label");
        break;
      }
    }
    expect(targetLabel).not.toBeNull();

    for (let index = 0; index < (await enabledInputs.count()); index += 1) {
      const input = enabledInputs.nth(index);
      if (Number(await input.inputValue()) > 0) {
        await input.fill("0");
      }
    }
    await dialog.getByLabel(targetLabel).fill(String(booking.numberOfPeople));

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/bookings/${booking.id}/tables`) &&
        response.request().method() === "PUT",
    );
    await dialog.getByRole("button", { name: "Save table assignment" }).click();
    expect((await responsePromise).status()).toBe(200);

    await expect(dialog).toHaveCount(0);
    const targetTableNumber = targetLabel.match(/table (\d+)$/)?.[1];
    await expect(card).toContainText(`Table ${targetTableNumber} (2 seats)`);
  });

  test("employee cannot save a table allocation that does not match party size", async ({ page }) => {
    await createBooking(page.request, bookingData);
    await openDinnerSlot(page);

    const card = await getBookingCard(page);
    await card.getByRole("button", { name: /^Reassign tables / }).click();
    const dialog = page.getByRole("dialog", { name: "Reassign tables" });
    const tableInputs = dialog.locator(
      'input[aria-label^="Seats assigned to table"]:enabled',
    );
    await expect(tableInputs.first()).toBeVisible();

    for (let index = 0; index < (await tableInputs.count()); index += 1) {
      await tableInputs.nth(index).fill("0");
    }

    await expect(
      dialog.getByRole("button", { name: "Save table assignment" }),
    ).toBeDisabled();
  });
});
