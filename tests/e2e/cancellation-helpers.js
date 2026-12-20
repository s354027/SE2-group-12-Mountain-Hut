import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect } from "./fixtures.js";

const execFileAsync = promisify(execFile);

export async function createBooking(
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

export function dateInDays(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

export async function login(page, { email, password }) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL("/");
}

export async function checkAvailability(request, { date, startTime, partySize }) {
    const query = new URLSearchParams({ date, startTime, partySize: String(partySize) });
    const response = await request.get(`/api/availability?${query}`);
    expect(response.ok()).toBeTruthy();

    return response.json();
}

export function cancelDialog(page) {
    return page.getByRole("dialog", { name: "Cancel booking?" });
}

export async function readBookingFromDb(bookingId) {
    const { stdout } = await execFileAsync(
        process.execPath,
        ["scripts/get-e2e-booking.js", String(bookingId)],
        { cwd: "backend" },
    );

    return JSON.parse(stdout);
}
