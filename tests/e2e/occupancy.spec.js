import { test, expect } from "./fixtures.js";

// The E2E preparation script seeds lunch and dinner slots for the next seven
// days. The shared fixture resets bookings in the dedicated E2E database.
function tomorrowDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function navigation(page) {
  return page.getByRole("navigation", { name: "Main navigation" });
}

async function openOccupancy(page, date) {
  await navigation(page).getByRole("link", { name: "Occupancy", exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/occupancy$/);
  await expect(page.getByRole("heading", { name: "Occupancy", exact: true })).toBeVisible();
  await page.getByLabel("Date", { exact: true }).fill(date);
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue(date);
  const dateLabel = new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "short", year: "numeric",
  });
  const day = page.getByRole("region", { name: dateLabel, exact: true });
  const lunch = day.getByRole("article", { name: /^Lunch · 12:00/ });
  await expect(lunch).toBeVisible();
  return lunch;
}

async function expectSeats(container, label, booked, total) {
  const progress = container.getByRole("progressbar", { name: label, exact: true });
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAttribute("max", String(total));
  await expect(progress).toHaveAttribute("value", String(booked));
  await expect(progress).toHaveAttribute(
    "aria-valuetext", `${booked} booked, ${total - booked} remaining, ${total} total seats`,
  );
  // Also assert the visible seat counts, not just the progress bar attributes.
  const counts = progress.locator("..").locator(".occupancy-seat-counts > span");
  await expect(counts).toHaveText([
    `${booked} booked / ${total} seats`,
    `${total - booked} remaining`,
  ]);
}

test("employee sees booked and remaining seats update after a staff booking (MH-184)", async ({ page }) => {
  const date = tomorrowDate();
  const partySize = 2;

  await test.step("Log in as an employee", async () => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("employee.demo@mountainhut.local");
    await page.getByLabel("Password", { exact: true }).fill("DemoEmployee123");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  const lunch = await openOccupancy(page, date);
  const slotProgress = lunch.getByRole("progressbar", { name: "Slot occupancy" });
  const total = Number(await slotProgress.getAttribute("max"));
  expect(total).toBeGreaterThanOrEqual(partySize);
  await expectSeats(lunch, "Slot occupancy", 0, total);
  await expect(lunch.getByText("0 bookings", { exact: true })).toBeVisible();

  // Save each table's initial capacity; the test does not assume which table
  // the real allocation algorithm will choose.
  const tableBars = lunch.getByRole("progressbar", { name: /^Table \d+ occupancy$/ });
  expect(await tableBars.count()).toBeGreaterThan(0);
  const initialTables = await tableBars.evaluateAll((bars) => bars.map((bar) => ({
    label: bar.getAttribute("aria-label"),
    capacity: Number(bar.max),
  })));
  expect(initialTables.reduce((sum, table) => sum + table.capacity, 0)).toBe(total);
  for (const table of initialTables) {
    await expectSeats(lunch, table.label, 0, table.capacity);
  }

  const dinner = page.getByRole("article", { name: /^Dinner · 19:00/ });
  await expect(dinner).toBeVisible();
  const dinnerTotal = Number(await dinner.getByRole("progressbar", { name: "Slot occupancy" }).getAttribute("max"));
  await expectSeats(dinner, "Slot occupancy", 0, dinnerTotal);

  const booking = await test.step("Create a real reservation through the staff UI", async () => {
    await navigation(page).getByRole("link", { name: "Bookings", exact: true }).click();
    await page.getByRole("link", { name: "Create booking", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Reserve for a hiker" })).toBeVisible();
    await page.getByLabel("Date", { exact: true }).fill(date);
    await page.getByLabel("Arrival time").fill("12:00");
    await page.getByLabel("Number of people").selectOption(String(partySize));
    await page.getByRole("button", { name: "Check availability" }).click();
    await expect(page.getByRole("status")).toContainText("Available");

    // Quick entry is the existing walk-in booking flow, so no additional
    // hiker registration or email verification is required.
    await page.getByRole("tab", { name: "Quick entry" }).click();
    await page.getByLabel("Name *").fill("E2E Occupancy Guest");

    const responsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/bookings/staff" &&
      response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Confirm staff booking" }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const created = await response.json();
    expect(created).toMatchObject({ numberOfPeople: partySize, status: "CONFIRMED" });
    expect(created.tables.reduce((sum, table) => sum + table.allocatedSeats, 0)).toBe(partySize);
    await expect(page.getByRole("heading", { name: "Booking confirmed" })).toBeVisible();
    await expect(page.getByText(`Booking reference: ${created.id}`, { exact: true })).toBeVisible();
    return created;
  });

  await test.step("Return to occupancy and verify updated seat counts", async () => {
    const updatedLunch = await openOccupancy(page, date);
    await expectSeats(updatedLunch, "Slot occupancy", partySize, total);
    await expect(updatedLunch.getByText("1 booking", { exact: true })).toBeVisible();
    const allocatedByLabel = new Map(booking.tables.map((table) => [
      `Table ${table.tableNumber} occupancy`, table.allocatedSeats,
    ]));
    for (const table of initialTables) {
      await expectSeats(updatedLunch, table.label, allocatedByLabel.get(table.label) ?? 0, table.capacity);
    }
    await expectSeats(dinner, "Slot occupancy", 0, dinnerTotal);
  });

  await test.step("Refresh and verify the booking remains reflected", async () => {
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expectSeats(lunch, "Slot occupancy", partySize, total);
    await expect(lunch.getByText("1 booking", { exact: true })).toBeVisible();
  });
});
