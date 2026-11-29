import { test, expect } from "./fixtures.js";

const dateWithOffset = (offsetDays) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const todayDate = () => dateWithOffset(0);
const tomorrowDate = () => dateWithOffset(1);
const pastDate = () => dateWithOffset(-5);

const formatDate = (date) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00`));

function mealCard(page, mealName) {
  return page.locator("article.meals-card").filter({
    has: page.getByRole("heading", { level: 3, name: mealName }),
  });
}

test("defaults to today's date and shows it in the heading", async ({
  page,
}) => {
  await page.goto("/meals");

  const today = todayDate();

  await expect(page.getByLabel("Select a date")).toHaveValue(today);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    formatDate(today),
  );
});

test("shows the page header", async ({ page }) => {
  await page.goto("/meals");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Meals at Mountain Hut",
    }),
  ).toBeVisible();
});

test("updates the heading and meals when another date is selected", async ({
  page,
}) => {
  await page.goto("/meals");

  const tomorrow = tomorrowDate();
  const dateInput = page.getByLabel("Select a date");

  await dateInput.fill(tomorrow);

  await expect(dateInput).toHaveValue(tomorrow);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(
    formatDate(tomorrow),
  );
  await expect(mealCard(page, "Dinner")).toBeVisible();
  await expect(
    mealCard(page, "Dinner").getByText("Soup, main course and dessert"),
  ).toBeVisible();
});

test("shows a prompt when no date is selected", async ({ page }) => {
  await page.goto("/meals");

  await page.getByLabel("Select a date").fill("");

  await expect(
    page.getByText("Select a date to see the meals served at the hut."),
  ).toBeVisible();
  await expect(page.locator("article.meals-card")).toHaveCount(0);
});

test("shows no meals for a date outside the seeded range", async ({ page }) => {
  await page.goto("/meals");

  await page.getByLabel("Select a date").fill(pastDate());

  await expect(
    page.getByText(
      "No meals scheduled for this date. Please choose another day.",
    ),
  ).toBeVisible();
  await expect(page.locator("article.meals-card")).toHaveCount(0);
});

test("shows a network error when meal details cannot be fetched", async ({
  page,
}) => {
  await page.goto("/meals");
  await expect(page.locator("article.meals-card")).toHaveCount(2);

  await page.context().setOffline(true);
  await page.getByLabel("Select a date").fill(tomorrowDate());

  await expect(page.getByRole("alert")).toBeVisible();
});

test("shows today's lunch details", async ({ page }) => {
  await page.goto("/meals");

  const lunch = mealCard(page, "Lunch");

  await expect(lunch).toBeVisible();
  await expect(lunch.getByText("12:00 – 14:00")).toBeVisible();
  await expect(
    lunch.getByRole("heading", { level: 4, name: "Menu" }),
  ).toBeVisible();
  await expect(lunch.getByText("Pasta, main course and dessert")).toBeVisible();
  await expect(lunch.getByText("€18.00")).toBeVisible();
});

test("shows today's dinner details", async ({ page }) => {
  await page.goto("/meals");

  const dinner = mealCard(page, "Dinner");

  await expect(dinner).toBeVisible();
  await expect(dinner.getByText("19:00 – 21:00")).toBeVisible();
  await expect(
    dinner.getByRole("heading", { level: 4, name: "Menu" }),
  ).toBeVisible();
  await expect(dinner.getByText("Soup, main course and dessert")).toBeVisible();
  await expect(dinner.getByText("Price not specified")).toBeVisible();
});
