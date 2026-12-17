import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test, expect } from "./fixtures.js";

const execFileAsync = promisify(execFile);

const EMPLOYEE = {
  email: "employee.demo@mountainhut.local",
  password: "DemoEmployee123",
};
const WARDEN = {
  email: "warden.demo@mountainhut.local",
  password: "DemoWarden123",
};

// Seed: 7 tables, 28 seats per slot; LUNCH at 12:00 and DINNER at 19:00.
const SLOT_CAPACITY = 28;
const DINNER_TIME = "19:15";

function dateInDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

async function login(page, { email, password }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page).toHaveURL("/");
}

async function checkAvailability(request, { date, startTime, partySize }) {
  const query = new URLSearchParams({
    date,
    startTime,
    partySize: String(partySize),
  });
  const response = await request.get(`/api/availability?${query}`);
  expect(response.ok()).toBeTruthy();

  return response.json();
}

async function createBooking(
  request,
  { hiker, date, startTime, partySize, dietaryRequirements = [] },
) {
  const availability = await checkAvailability(request, {
    date,
    startTime,
    partySize,
  });
  expect(availability.available).toBe(true);

  const response = await request.post("/api/bookings/staff", {
    data: {
      hiker,
      slotId: availability.slotId,
      numberOfPeople: partySize,
      dietaryRequirements,
    },
  });
  expect(response.status()).toBe(201);

  const booking = await response.json();
  expect(booking.status).toBe("CONFIRMED");

  return booking;
}

async function openBookingsPage(page, expectedCards = 1) {
  await page.goto("/staff/bookings");
  await expect(
    page.getByRole("heading", { name: "Manage reservations" }),
  ).toBeVisible();

  await page.getByLabel("Date").fill(dateInDays(1));
  await expect(page.locator("#staff-bookings-slot")).toBeEnabled();
  await page
    .locator("#staff-bookings-slot")
    .selectOption({ label: "19:00 – 21:00" });

  await expect(bookingCards(page)).toHaveCount(expectedCards);
}

async function readBookingFromDb(bookingId) {
  const { stdout } = await execFileAsync(
    process.execPath,
    ["scripts/get-e2e-booking.js", String(bookingId)],
    { cwd: "backend" },
  );

  return JSON.parse(stdout);
}

function bookingCards(page) {
  return page.locator("article.staff-booking-card");
}

function bookingCard(page, hikerName) {
  return bookingCards(page).filter({
    has: page.getByRole("heading", { name: hikerName, exact: true }),
  });
}

function cancelDialog(page) {
  return page.getByRole("dialog", { name: "Cancel booking?" });
}

async function openCancelDialog(card, page) {
  await card.getByRole("button", { name: /^Cancel booking for / }).click();

  const dialog = cancelDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("This action cannot be undone.");

  return dialog;
}

async function confirmCancellation(page) {
  const responsePromise = page.waitForResponse(
    (response) =>
      /\/api\/bookings\/\d+\/cancel$/.test(response.url()) &&
      response.request().method() === "PATCH",
  );

  await cancelDialog(page)
    .getByRole("button", { name: "Cancel booking", exact: true })
    .click();

  const response = await responsePromise;

  return { status: response.status(), body: await response.json() };
}

test.describe("Warden cancels a booking", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, WARDEN);
  });

  test("warden cancels a booking from the staff booking page", async ({
    page,
  }) => {
    const booking = await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: 3,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    await openBookingsPage(page);

    const card = bookingCard(page, "Demo Hiker");
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 peanut allergy");

    await openCancelDialog(card, page);
    const { status, body } = await confirmCancellation(page);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: booking.id,
      hikerId: booking.hikerId,
      slotId: booking.slotId,
      numberOfPeople: 3,
      status: "CANCELLED",
    });

    // The dialog closes and the staff page removes the cancelled booking.
    await expect(cancelDialog(page)).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await expect(
      page.getByText("No active reservations for this slot."),
    ).toBeVisible();

    // The cancellation is persisted.
    await openBookingsPage(page, 0);
    await expect(bookingCards(page)).toHaveCount(0);

    const stored = await readBookingFromDb(booking.id);
    expect(stored.status).toBe("CANCELLED");
    expect(stored.numberOfPeople).toBe(3);
  });

  test("closing the dialog without confirming keeps the booking", async ({
    page,
  }) => {
    const booking = await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: 2,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    let cancelRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().endsWith("/cancel")) {
        cancelRequests++;
      }
    });

    await openBookingsPage(page);

    const card = bookingCard(page, "Demo Hiker");

    // "Keep booking" button.
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 peanut allergy");

    let dialog = await openCancelDialog(card, page);
    await dialog.getByRole("button", { name: /^Keep booking$/i }).click();
    await expect(cancelDialog(page)).toHaveCount(0);

    // Backdrop close.
    dialog = await openCancelDialog(card, page);
    await page.locator(".staff-booking-cancel-modal").click({
      position: { x: 5, y: 5 },
    });
    await expect(cancelDialog(page)).toHaveCount(0);

    // Escape key.
    await openCancelDialog(card, page);
    await page.keyboard.press("Escape");
    await expect(cancelDialog(page)).toHaveCount(0);

    expect(cancelRequests).toBe(0);
    await expect(bookingCards(page)).toHaveCount(1);
    await expect(
      card.getByRole("button", { name: /^Cancel booking for / }),
    ).toBeVisible();

    expect((await readBookingFromDb(booking.id)).status).toBe("CONFIRMED");
  });

  test("cancelling releases the places so the slot can be booked again", async ({
    page,
  }) => {
    const date = dateInDays(1);

    // Fill the whole dinner slot.
    const booking = await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: SLOT_CAPACITY,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    const full = await checkAvailability(page.request, {
      date,
      startTime: DINNER_TIME,
      partySize: 1,
    });
    expect(full.available).toBe(false);

    await openBookingsPage(page);
    await openCancelDialog(bookingCard(page, "Demo Hiker"), page);
    const { status } = await confirmCancellation(page);
    expect(status).toBe(200);
    await expect(bookingCards(page)).toHaveCount(0);

    // The seats are available again for other guests.
    const freed = await checkAvailability(page.request, {
      date,
      startTime: DINNER_TIME,
      partySize: SLOT_CAPACITY,
    });
    expect(freed.available).toBe(true);
    expect(freed.slotId).toBe(booking.slotId);

    // The warden can book the same slot again
    await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: 2,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    // The bookings page shows the new one.
    await openBookingsPage(page, 1);

    const card = bookingCard(page, "Demo Hiker");
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 peanut allergy");

    // Cancel the booking to clear the state
    await openCancelDialog(card, page);
    await confirmCancellation(page);
  });

  test("staff cannot use the warden cancellation endpoint", async ({
    page,
  }) => {
    await page.request.post("/api/auth/logout");
    await login(page, EMPLOYEE);
    const booking = await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: 2,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    await openBookingsPage(page);

    const card = bookingCard(page, "Demo Hiker");
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 peanut allergy");

    await expect(
      card.getByRole("button", { name: /^Cancel booking for / }),
    ).toHaveCount(0);

    const response = await page.request.patch(
      `/api/bookings/${booking.id}/cancel`,
    );
    expect(response.status()).toBe(403);

    expect((await readBookingFromDb(booking.id)).status).toBe("CONFIRMED");
  });

  test("warden can not cancel an already cancelled booking", async ({
    page,
  }) => {
    const booking = await createBooking(page.request, {
      hiker: {
        mode: "EXISTING",
        id: 1,
      },
      date: dateInDays(1),
      startTime: DINNER_TIME,
      partySize: 2,
      dietaryRequirements: [
        { allergies: true, description: "1 peanut allergy" },
      ],
    });

    await openBookingsPage(page);

    const card = bookingCard(page, "Demo Hiker");
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 peanut allergy");

    await openCancelDialog(card, page);
    const { status, body } = await confirmCancellation(page);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: booking.id,
      hikerId: booking.hikerId,
      slotId: booking.slotId,
      numberOfPeople: 2,
      status: "CANCELLED",
    });

    const response = await page.request.patch(
      `/api/bookings/${booking.id}/cancel`,
    );
    expect(response.status()).toBe(409);

    expect((await readBookingFromDb(booking.id)).status).toBe("CANCELLED");
  });
});
