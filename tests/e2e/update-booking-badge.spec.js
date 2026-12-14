import { test, expect } from "./fixtures.js";

function dateAfter(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function tomorrowDate() {
  return dateAfter(1);
}

async function loginAs(page, email, password) {
  const logoutButton = page.getByRole("button", { name: "Log out" });
  if (await logoutButton.isVisible()) {
    await logoutButton.click();
  }

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login" }).click();
  await expect(page).toHaveURL("/");
}

async function loginAsEmployee(page) {
  await loginAs(page, "employee.demo@mountainhut.local", "DemoEmployee123");
}

async function loginAsHiker(page) {
  await loginAs(page, "hiker.demo@mountainhut.local", "DemoHiker123");
}

async function findAvailableTable(page) {
  await page.goto("/staff/bookings");
  await page.getByRole("link", { name: "Create booking" }).click();
  await expect(
    page.getByRole("heading", { name: "Reserve for a hiker" }),
  ).toBeVisible();
  await page.getByLabel("Date").fill(tomorrowDate());
  await page.getByLabel("Arrival time").fill("12:00");
  await page.getByLabel("Number of people").selectOption("2");
  await page.getByRole("button", { name: "Check availability" }).click();
  await expect(page.getByRole("status")).toContainText("Available");
}

async function confirmStaffBooking(page) {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/bookings/staff") &&
      response.request().method() === "POST",
  );

  await page.getByRole("button", { name: "Confirm staff booking" }).click();

  return responsePromise;
}

async function bookForHiker(page) {
  await page.getByLabel("Search by name, phone or email").fill("Demo Hiker");
  const hikerResult = page.getByRole("button", { name: /Demo Hiker/ });
  await hikerResult.waitFor();
  await hikerResult.click();

  const response = await confirmStaffBooking(page);
  expect(response.status()).toBe(201);
}

async function findBooking(page) {
  const date = tomorrowDate();
  const slotsResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/slots") &&
      url.searchParams.get("date") === date &&
      response.request().method() === "GET"
    );
  });
  await page.getByLabel("Date").fill(date);
  await slotsResponse;

  const slotSelect = page.locator("#staff-bookings-slot");
  await slotSelect.selectOption({ label: "12:00 – 14:00" });
}

async function updateBooking(page) {
  await findBooking(page);
  await page.getByRole("button", { name: "Modify booking" }).click();
  await expect(
    page.getByRole("dialog", { name: "Modify booking" }),
  ).toBeVisible();
  await page.getByLabel("Number of people").fill("1");
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/bookings/") &&
      response.url().endsWith("/staff") &&
      response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  return responsePromise;
}

test("hiker can see the update badge when staff modify a booking", async ({
  page,
}) => {
  await loginAsHiker(page);
  await page.goto("/bookings");
  await expect(page.getByText("No upcoming bookings")).toBeVisible();

  await loginAsEmployee(page);
  await findAvailableTable(page);

  await bookForHiker(page);
  await page.getByRole("link", { name: "Back to bookings" }).click();
  const response = await updateBooking(page);
  expect(response.status()).toBe(200);

  await loginAsHiker(page);
  await page.goto("/bookings");
  await expect(page.getByText(/^Updated by the hut on /)).toBeVisible();
});
