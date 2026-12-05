import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import Meals from "../src/pages/Meals.jsx";

const EMPTY_MESSAGE =
    "No meals scheduled for this date. Please choose another day.";

const SELECT_DATE_MESSAGE =
    "Select a date to see the meals served at the hut.";

function localDate(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + offset);

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}

function mealSlot(overrides = {}) {
    return {
        date: localDate(),
        meal: "LUNCH",
        startTime: "12:00:00",
        duration: 90,
        menus: [
            {
                description: "Polenta with mushrooms",
                price: 12.50
            }
        ],
        ...overrides
    };
}

function response(data, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    };
}

function mockResponse(data, status = 200) {
    fetch.mockResolvedValueOnce(response(data, status));
}

function pendingRequest() {
    let resolve;
    let reject;

    fetch.mockImplementationOnce(() => new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    }));

    return {
        resolve: (data, status = 200) => resolve(response(data, status)),
        reject: (error) => reject(error)
    };
}

function selectDate(value) {
    fireEvent.change(screen.getByLabelText("Select a date"), {
        target: { value }
    });
}

function getResults() {
    return screen.getByRole("region");
}

function expectMealRequest(callNumber, date) {
    expect(fetch).toHaveBeenNthCalledWith(
        callNumber,
        `/api/public/meal-details?date=${date}`,
        {
            method: "GET",
            headers: undefined,
            credentials: "include",
            body: undefined
        }
    );
}

async function renderEmpty() {
    mockResponse([]);

    render(<Meals />);

    await screen.findByText(EMPTY_MESSAGE);
}

describe("Meals", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // INITIAL LOADING

    it("loads today's meals and displays the loading and empty states", async () => {
        const request = pendingRequest();

        render(<Meals />);

        expect(screen.getByRole("heading", {
            name: "Meals",
            level: 1
        })).toBeInTheDocument();

        expect(screen.getByLabelText("Select a date"))
            .toHaveValue(localDate());

        expect(screen.getByRole("button", {
            name: "Today"
        })).toHaveAttribute("aria-pressed", "true");

        expect(screen.getByRole("status"))
            .toHaveTextContent("Loading meal details…");

        expect(getResults())
            .toHaveAttribute("aria-busy", "true");

        expectMealRequest(1, localDate());

        request.resolve([]);

        expect(await screen.findByText(EMPTY_MESSAGE))
            .toBeInTheDocument();

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");

        expect(screen.queryByRole("article"))
            .not.toBeInTheDocument();

        // Selecting the current date must not trigger another request.
        fireEvent.click(screen.getByRole("button", {
            name: "Today"
        }));

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(screen.getByText(EMPTY_MESSAGE))
            .toBeInTheDocument();
    });

    // MEAL AND MENU RENDERING

    it("renders lunch, dinner, menu prices and missing menus", async () => {
        mockResponse([
            mealSlot(),
            mealSlot({
                meal: "DINNER",
                startTime: "19:00:00",
                duration: 120,
                menus: [
                    {
                        description: "Mushroom risotto",
                        price: "18.50"
                    },
                    {
                        description: "Vegetarian soup",
                        price: null
                    },
                    {
                        description: "Complimentary bread",
                        price: 0
                    }
                ]
            }),
            mealSlot({
                startTime: "14:00:00",
                duration: 60,
                menus: []
            })
        ]);

        render(<Meals />);

        await screen.findByText("Polenta with mushrooms");

        const cards = screen.getAllByRole("article");

        expect(cards).toHaveLength(3);

        const lunch = within(cards[0]);

        expect(lunch.getByRole("heading", {
            name: "Lunch",
            level: 3
        })).toBeInTheDocument();

        expect(lunch.getByText("12:00 – 13:30"))
            .toBeInTheDocument();

        expect(lunch.getByRole("heading", {
            name: "Menu",
            exact: true
        })).toBeInTheDocument();

        expect(lunch.getByText("€12.50"))
            .toBeInTheDocument();

        expect(lunch.getByText("Polenta with mushrooms"))
            .toBeInTheDocument();

        const dinner = within(cards[1]);

        expect(dinner.getByRole("heading", {
            name: "Dinner",
            level: 3
        })).toBeInTheDocument();

        expect(dinner.getByText("19:00 – 21:00"))
            .toBeInTheDocument();

        expect(dinner.getByRole("heading", {
            name: "Menu 1"
        })).toBeInTheDocument();

        expect(dinner.getByRole("heading", {
            name: "Menu 2"
        })).toBeInTheDocument();

        expect(dinner.getByRole("heading", {
            name: "Menu 3"
        })).toBeInTheDocument();

        expect(dinner.getByText("€18.50"))
            .toBeInTheDocument();

        expect(dinner.getByText("Mushroom risotto"))
            .toBeInTheDocument();

        expect(dinner.getByText("Vegetarian soup"))
            .toBeInTheDocument();

        expect(dinner.getByText("Price not specified"))
            .toBeInTheDocument();

        expect(dinner.getByText("€0.00"))
            .toBeInTheDocument();

        expect(dinner.getByText("Complimentary bread"))
            .toBeInTheDocument();

        const noMenu = within(cards[2]);

        expect(noMenu.getByText("14:00 – 15:00"))
            .toBeInTheDocument();

        expect(noMenu.getByText("No menu published yet."))
            .toBeInTheDocument();

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();
    });

    // TIME FORMATTING

    it.each([
        [90, "23:30 – 01:00 (+1 day)"],
        [1500, "23:30 – 00:30 (+2 days)"]
    ])(
        "formats meals extending beyond midnight (%s minutes)",
        async (duration, expectedTime) => {
            mockResponse([
                mealSlot({
                    meal: "DINNER",
                    startTime: "23:30:00",
                    duration
                })
            ]);

            render(<Meals />);

            expect(await screen.findByText(expectedTime))
                .toBeInTheDocument();
        }
    );

    // DATE NAVIGATION

    it("supports manual date selection, previous day, next day and today", async () => {
        await renderEmpty();

        // Select a date at the end of the year.
        mockResponse([]);

        selectDate("2099-12-31");

        await screen.findByText(EMPTY_MESSAGE);

        expectMealRequest(2, "2099-12-31");

        expect(screen.getByRole("heading", {
            level: 2
        })).toHaveTextContent("31 December 2099");

        expect(screen.getByRole("button", {
            name: "Today"
        })).toHaveAttribute("aria-pressed", "false");

        // Move to the following year.
        mockResponse([]);

        fireEvent.click(screen.getByRole("button", {
            name: "Next day"
        }));

        await screen.findByText(EMPTY_MESSAGE);

        expect(screen.getByLabelText("Select a date"))
            .toHaveValue("2100-01-01");

        expectMealRequest(3, "2100-01-01");

        // Return to the previous day.
        mockResponse([]);

        fireEvent.click(screen.getByRole("button", {
            name: "Previous day"
        }));

        await screen.findByText(EMPTY_MESSAGE);

        expect(screen.getByLabelText("Select a date"))
            .toHaveValue("2099-12-31");

        expectMealRequest(4, "2099-12-31");

        // Return to today.
        mockResponse([]);

        fireEvent.click(screen.getByRole("button", {
            name: "Today"
        }));

        await screen.findByText(EMPTY_MESSAGE);

        expect(screen.getByLabelText("Select a date"))
            .toHaveValue(localDate());

        expect(screen.getByRole("button", {
            name: "Today"
        })).toHaveAttribute("aria-pressed", "true");

        expectMealRequest(5, localDate());

        expect(fetch).toHaveBeenCalledTimes(5);
    });

    it.each([
        ["Previous day", -1],
        ["Next day", 1]
    ])(
        "handles an empty date and navigates using %s",
        async (buttonName, offset) => {
            mockResponse([mealSlot()]);

            render(<Meals />);

            await screen.findByText("Polenta with mushrooms");

            // Clearing the date must remove the previous results.
            selectDate("");

            expect(screen.getByLabelText("Select a date"))
                .toHaveValue("");

            expect(screen.getByRole("heading", {
                name: "Meal details"
            })).toBeInTheDocument();

            expect(screen.getByRole("status"))
                .toHaveTextContent(SELECT_DATE_MESSAGE);

            expect(screen.queryByRole("article"))
                .not.toBeInTheDocument();

            expect(getResults())
                .toHaveAttribute("aria-busy", "false");

            expect(fetch).toHaveBeenCalledTimes(1);

            // Navigation from an empty date uses today's date.
            mockResponse([]);

            fireEvent.click(screen.getByRole("button", {
                name: buttonName
            }));

            await screen.findByText(EMPTY_MESSAGE);

            expect(screen.getByLabelText("Select a date"))
                .toHaveValue(localDate(offset));

            expectMealRequest(2, localDate(offset));

            expect(fetch).toHaveBeenCalledTimes(2);
        }
    );

    // ERROR HANDLING

    it.each([
        null,
        { slots: [] }
    ])(
        "rejects unexpected API response formats (%j)",
        async (data) => {
            mockResponse(data);

            render(<Meals />);

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(
                    "Unexpected meal details response."
                );

            expect(getResults())
                .toHaveAttribute("aria-busy", "false");

            expect(screen.queryByRole("article"))
                .not.toBeInTheDocument();

            expect(screen.queryByText(EMPTY_MESSAGE))
                .not.toBeInTheDocument();
        }
    );

    it("displays API errors and clears them when selecting another date", async () => {
        mockResponse({
            error: "Meal service unavailable"
        }, 500);

        render(<Meals />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Meal service unavailable");

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");

        const request = pendingRequest();

        selectDate("2099-07-14");

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("status"))
            .toHaveTextContent("Loading meal details…");

        expect(getResults())
            .toHaveAttribute("aria-busy", "true");

        expectMealRequest(2, "2099-07-14");

        request.resolve([
            mealSlot({
                date: "2099-07-14"
            })
        ]);

        expect(await screen.findByText("Polenta with mushrooms"))
            .toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");
    });

    it("displays a fallback error when the request has no error message", async () => {
        fetch.mockRejectedValueOnce({});

        render(<Meals />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Could not load meal details.");

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");

        expect(screen.queryByRole("article"))
            .not.toBeInTheDocument();
    });

    // CONCURRENT REQUESTS

    it.each(["success", "failure"])(
        "ignores an obsolete request ending in %s",
        async (outcome) => {
            const oldRequest = pendingRequest();

            render(<Meals />);

            expect(screen.getByRole("status"))
                .toHaveTextContent("Loading meal details…");

            const newRequest = pendingRequest();

            // Change the date before the previous request completes.
            selectDate("2099-07-14");

            expectMealRequest(2, "2099-07-14");

            await act(async () => {
                if (outcome === "success") {
                    oldRequest.resolve([
                        mealSlot({
                            menus: [
                                {
                                    description: "Obsolete menu",
                                    price: 10
                                }
                            ]
                        })
                    ]);
                } else {
                    oldRequest.reject(
                        new Error("Obsolete request failed")
                    );
                }
            });

            // The previous request must not modify the current state.
            expect(screen.queryByText("Obsolete menu"))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            expect(screen.getByRole("status"))
                .toHaveTextContent("Loading meal details…");

            expect(getResults())
                .toHaveAttribute("aria-busy", "true");

            newRequest.resolve([
                mealSlot({
                    date: "2099-07-14",
                    menus: [
                        {
                            description: "Current menu",
                            price: 15
                        }
                    ]
                })
            ]);

            expect(await screen.findByText("Current menu"))
                .toBeInTheDocument();

            expect(screen.queryByText("Obsolete menu"))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            expect(getResults())
                .toHaveAttribute("aria-busy", "false");

            expect(fetch).toHaveBeenCalledTimes(2);
        }
    );

    it("preserves the latest results when an older response arrives later", async () => {
        const oldRequest = pendingRequest();

        render(<Meals />);

        mockResponse([
            mealSlot({
                date: "2099-07-14",
                menus: [
                    {
                        description: "Latest menu",
                        price: 20
                    }
                ]
            })
        ]);

        selectDate("2099-07-14");

        expect(await screen.findByText("Latest menu"))
            .toBeInTheDocument();

        // Complete the older request after the latest one.
        await act(async () => {
            oldRequest.resolve([
                mealSlot({
                    menus: [
                        {
                            description: "Outdated menu",
                            price: 10
                        }
                    ]
                })
            ]);
        });

        expect(screen.getByText("Latest menu"))
            .toBeInTheDocument();

        expect(screen.queryByText("Outdated menu"))
            .not.toBeInTheDocument();

        expect(screen.getByLabelText("Select a date"))
            .toHaveValue("2099-07-14");

        expect(getResults())
            .toHaveAttribute("aria-busy", "false");

        expect(fetch).toHaveBeenCalledTimes(2);
    });
});