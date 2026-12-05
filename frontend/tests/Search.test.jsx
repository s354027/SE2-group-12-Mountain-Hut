import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Search from "../src/pages/Search.jsx";
import { useAuth } from "../src/auth/AuthContext.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
    useAuth: vi.fn()
}));

const scrollIntoView = vi.fn();

const originalScrollDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype, "scrollIntoView"
);

function availableResult(overrides = {}) {
    return {
        available: true,
        slotId: 1,
        date: "2099-07-14",
        partySize: 3,
        startTime: "12:00:00",
        duration: 60,
        summary: "Three seats are available.",
        tables: [
            {
                id: 1,
                tableNumber: 3,
                allocatedSeats: 2
            },
            {
                id: 2,
                tableNumber: 4,
                allocatedSeats: 1
            }
        ],
        ...overrides
    };
}

function mockResponse(data, status = 200) {
    fetch.mockResolvedValueOnce({
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    });
}

// Exposes navigation state without rendering the actual booking page.
function BookingStub() {
    const { state } = useLocation();

    return (
        <>
            <h1>Booking stub</h1>
            <pre data-testid="booking-state">
                {JSON.stringify(state)}
            </pre>
        </>
    );
}

function renderPage(user = null) {
    useAuth.mockReturnValue({ user });

    return render(
        <MemoryRouter initialEntries={["/search"]}>
            <Routes>
                <Route path="/search" element={<Search />} />
                <Route path="/booking" element={<BookingStub />} />
            </Routes>
        </MemoryRouter>
    );
}

function fillSearch({
    date = "2099-07-14",
    time = "12:30",
    partySize = "3"
} = {}) {
    fireEvent.change(screen.getByLabelText("YOUR DATE"), {
        target: { value: date }
    });

    fireEvent.change(screen.getByLabelText("ARRIVAL TIME"), {
        target: { value: time }
    });

    fireEvent.change(screen.getByLabelText("YOUR PARTY"), {
        target: { value: partySize }
    });
}

function submitSearch() {
    fireEvent.click(screen.getByRole("button", {
        name: /find a table/i
    }));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());

    Object.defineProperty(Element.prototype, "scrollIntoView", {
        configurable: true,
        writable: true,
        value: scrollIntoView
    });
});

afterEach(() => {
    vi.unstubAllGlobals();

    if (originalScrollDescriptor) {
        Object.defineProperty(
            Element.prototype,
            "scrollIntoView",
            originalScrollDescriptor
        );
    } else {
        delete Element.prototype.scrollIntoView;
    }

    vi.restoreAllMocks();
});

describe("Search", () => {

    // Verifies the initial form values and available party sizes.
    it("renders the search form with correct default values", () => {
        renderPage();

        const dateInput = screen.getByLabelText("YOUR DATE");
        const partySelect = screen.getByLabelText("YOUR PARTY");

        expect(dateInput).not.toHaveValue("");
        expect(dateInput.value).toBe(dateInput.min);
        expect(dateInput).toBeRequired();

        expect(screen.getByLabelText("ARRIVAL TIME"))
            .toHaveValue("12:00");

        expect(screen.getByLabelText("ARRIVAL TIME"))
            .toBeRequired();

        expect(partySelect).toHaveValue("2");

        expect(within(partySelect).getAllByRole("option"))
            .toHaveLength(12);

        expect(within(partySelect).getByRole("option", {
            name: "1 guest", exact: true
        })).toHaveValue("1");

        expect(within(partySelect).getByRole("option", {
            name: "12 guests", exact: true
        })).toHaveValue("12");

        expect(screen.getByRole("button", {
            name: /find a table/i
        })).toBeEnabled();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Displays the table allocation and forwards it to the booking page.
    it("displays availability and allows an authenticated hiker to continue", async () => {
        const result = availableResult();

        mockResponse(result);

        renderPage({
            id: 1,
            role: "HIKER"
        });

        fillSearch();
        submitSearch();

        expect(await screen.findByText("AVAILABLE", {
            exact: true
        })).toBeInTheDocument();

        expect(fetch).toHaveBeenCalledWith(
            "/api/availability?date=2099-07-14&startTime=12%3A30&partySize=3",
            {
                method: "GET",
                headers: undefined,
                credentials: "include",
                body: undefined
            }
        );

        expect(screen.getByRole("heading", {
            name: "A seat in the mountains."
        })).toBeInTheDocument();

        expect(screen.getByText(
            /14 July 2099 · 12:30 · 3 guests/
        )).toBeInTheDocument();

        expect(screen.getByText("Three seats are available."))
            .toBeInTheDocument();

        expect(screen.getByText("TABLE 3")).toBeInTheDocument();
        expect(screen.getByText("TABLE 4")).toBeInTheDocument();
        expect(screen.getByText("2 seats")).toBeInTheDocument();
        expect(screen.getByText("1 seat")).toBeInTheDocument();

        expect(scrollIntoView).toHaveBeenCalledWith({
            behavior: "smooth",
            block: "start"
        });

        fireEvent.click(screen.getByRole("button", {
            name: /continue to booking/i
        }));

        expect(screen.getByRole("heading", {
            name: "Booking stub"
        })).toBeInTheDocument();

        const state = JSON.parse(
            screen.getByTestId("booking-state").textContent
        );

        expect(state).toEqual({
            availability: result,
            date: "2099-07-14",
            time: "12:30",
            numberOfPeople: 3
        });
    });

    // Preserves the booking selection for unauthenticated visitors.
    it("preserves availability information for guests before login", async () => {
        const result = availableResult({
            partySize: 1,
            summary: undefined,
            tables: [
                {
                    id: 1,
                    tableNumber: 3,
                    allocatedSeats: 1
                }
            ]
        });

        mockResponse(result);

        renderPage();

        fillSearch({ partySize: "1" });
        submitSearch();

        expect(await screen.findByText(
            "We found enough seats for your selected party."
        )).toBeInTheDocument();

        expect(screen.getByText(
            /14 July 2099 · 12:30 · 1 guest$/
        )).toBeInTheDocument();

        expect(screen.getByText("1 seat"))
            .toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", {
            name: /continue to booking/i
        }));

        const state = JSON.parse(
            screen.getByTestId("booking-state").textContent
        );

        expect(state).toEqual({
            availability: result,
            date: "2099-07-14",
            time: "12:30",
            numberOfPeople: 1,
            afterLogin: "booking"
        });
    });
        // Handles an available result without table details.
    it("handles missing table allocation details", async () => {
        mockResponse(availableResult({
            tables: undefined,
            summary: undefined
        }));

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByText(
            "We found enough seats for your selected party."
        )).toBeInTheDocument();

        expect(screen.queryByText("TABLE 3"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: /continue to booking/i
        })).toBeEnabled();
    });

    // Displays the appropriate reason when availability is not found.
    it.each([
        [
            { available: false, reason: "No available seats." },
            "No available seats."
        ],
        [
            { available: false },
            "There isn't a suitable table for those details. Try another time or party size."
        ]
    ])(
        "displays unavailable results correctly (%j)",
        async (result, expectedMessage) => {
            mockResponse(result);

            renderPage();

            fillSearch();
            submitSearch();

            expect(await screen.findByText("UNAVAILABLE", {
                exact: true
            })).toBeInTheDocument();

            expect(screen.getByRole("heading", {
                name: "Not this time."
            })).toBeInTheDocument();

            expect(screen.getByText(expectedMessage))
                .toBeInTheDocument();

            expect(screen.queryByRole("button", {
                name: /continue to booking/i
            })).not.toBeInTheDocument();

            fireEvent.click(screen.getByRole("button", {
                name: /adjust your search/i
            }));

            expect(screen.queryByText("UNAVAILABLE", {
                exact: true
            })).not.toBeInTheDocument();

            // The original search information must be preserved.
            expect(screen.getByLabelText("YOUR DATE"))
                .toHaveValue("2099-07-14");

            expect(screen.getByLabelText("ARRIVAL TIME"))
                .toHaveValue("12:30");

            expect(screen.getByLabelText("YOUR PARTY"))
                .toHaveValue("3");

            expect(scrollIntoView).toHaveBeenLastCalledWith({
                behavior: "smooth"
            });

            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );

        // Displays backend errors without allowing the user to continue.
    it("displays an API error when availability checking fails", async () => {
        mockResponse({
            error: "Internal server error"
        }, 500);

        renderPage();

        fillSearch();
        submitSearch();

        const alert = await screen.findByRole("alert");

        expect(alert).toHaveTextContent(
            "We couldn't complete that search."
        );

        expect(alert).toHaveTextContent(
            "Internal server error"
        );

        expect(screen.queryByRole("button", {
            name: /continue to booking/i
        })).not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: /find a table/i
        })).toBeEnabled();

        expect(scrollIntoView).toHaveBeenCalledWith({
            behavior: "smooth",
            block: "start"
        });
    });

    // Displays a default error when the request provides no message.
    it("displays a fallback message for errors without a message", async () => {
        fetch.mockRejectedValueOnce(new Error(""));

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent(
                "We couldn't check availability. Please try again."
            );

        expect(screen.getByRole("button", {
            name: /find a table/i
        })).toBeEnabled();

        expect(fetch).toHaveBeenCalledTimes(1);
    });

        // Prevents duplicate searches and removes outdated results.
    it("disables searching while a new request is pending", async () => {
        mockResponse(availableResult());

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByText("AVAILABLE", {
            exact: true
        })).toBeInTheDocument();

        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        fireEvent.change(screen.getByLabelText("ARRIVAL TIME"), {
            target: { value: "19:00" }
        });

        submitSearch();

        const loadingButton = screen.getByRole("button", {
            name: /checking/i
        });

        expect(loadingButton).toBeDisabled();

        // Previous results must be cleared during a new search.
        expect(screen.queryByText("AVAILABLE", {
            exact: true
        })).not.toBeInTheDocument();

        fireEvent.click(loadingButton);

        expect(fetch).toHaveBeenCalledTimes(2);

        resolveRequest({
            ok: true,
            status: 200,
            json: async () => ({
                available: false,
                reason: "No seats at this time."
            })
        });

        expect(await screen.findByText("No seats at this time."))
            .toBeInTheDocument();

        expect(screen.getByText(
            /14 July 2099 · 19:00 · 3 guests/
        )).toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: /find a table/i
        })).toBeEnabled();

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    // Allows users to recover from an unsuccessful API request.
    it("clears previous errors after a successful search", async () => {
        mockResponse({
            error: "Service unavailable"
        }, 503);

        mockResponse(availableResult());

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Service unavailable");

        submitSearch();

        expect(await screen.findByText("AVAILABLE", {
            exact: true
        })).toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: /continue to booking/i
        })).toBeEnabled();

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    // Clears outdated availability results when search parameters change.
    it.each([
        ["YOUR DATE", "2099-07-15"],
        ["ARRIVAL TIME", "19:00"],
        ["YOUR PARTY", "4"]
    ])(
        "clears previous availability when %s changes",
        async (field, newValue) => {
            mockResponse(availableResult());

            renderPage();

            fillSearch();
            submitSearch();

            expect(await screen.findByText("AVAILABLE", {
                exact: true
            })).toBeInTheDocument();

            expect(screen.getByRole("button", {
                name: /continue to booking/i
            })).toBeEnabled();

            // Change one of the search parameters.
            fireEvent.change(screen.getByLabelText(field), {
                target: { value: newValue }
            });

            // Previous results must no longer be displayed.
            expect(screen.queryByText("AVAILABLE", {
                exact: true
            })).not.toBeInTheDocument();

            expect(screen.queryByRole("button", {
                name: /continue to booking/i
            })).not.toBeInTheDocument();

            // The updated search parameter must be preserved.
            expect(screen.getByLabelText(field))
                .toHaveValue(newValue);

            expect(screen.getByRole("button", {
                name: /find a table/i
            })).toBeEnabled();

            // Changing a parameter must not trigger another request.
            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );

    // Removes outdated error messages when search parameters change.
    it("clears previous errors when search parameters change", async () => {
        mockResponse({
            error: "Internal server error"
        }, 500);

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Internal server error");

        fireEvent.change(screen.getByLabelText("YOUR PARTY"), {
            target: { value: "4" }
        });

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByLabelText("YOUR PARTY"))
            .toHaveValue("4");

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // Clears unavailable results when search parameters change.
    it("clears previous unavailable results when parameters change", async () => {
        mockResponse({
            available: false,
            reason: "No available seats."
        });

        renderPage();

        fillSearch();
        submitSearch();

        expect(await screen.findByText("UNAVAILABLE", {
            exact: true
        })).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText("ARRIVAL TIME"), {
            target: { value: "19:00" }
        });

        expect(screen.queryByText("UNAVAILABLE", {
            exact: true
        })).not.toBeInTheDocument();

        expect(screen.queryByText("No available seats."))
            .not.toBeInTheDocument();

        expect(screen.getByLabelText("ARRIVAL TIME"))
            .toHaveValue("19:00");

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // Prevents search parameters from changing during an ongoing request.
    it("disables search fields while the request is pending", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        renderPage();

        fillSearch();
        submitSearch();

        expect(screen.getByLabelText("YOUR DATE")).toBeDisabled();
        expect(screen.getByLabelText("ARRIVAL TIME")).toBeDisabled();
        expect(screen.getByLabelText("YOUR PARTY")).toBeDisabled();

        resolveRequest({
            ok: true,
            status: 200,
            json: async () => availableResult()
        });

        expect(await screen.findByText("AVAILABLE", {
            exact: true
        })).toBeInTheDocument();

        expect(screen.getByLabelText("YOUR DATE")).toBeEnabled();
        expect(screen.getByLabelText("ARRIVAL TIME")).toBeEnabled();
        expect(screen.getByLabelText("YOUR PARTY")).toBeEnabled();
    });

    // Verifies defensive formatting when search information is incomplete.
    it.each(["YOUR DATE", "ARRIVAL TIME"])(
        "handles missing search information for %s",
        async (field) => {
            mockResponse({
                available: false,
                reason: "Incomplete search information."
            });

            const { container } = renderPage();

            fillSearch();

            const input = screen.getByLabelText(field);

            fireEvent.change(input, {
                target: { value: "" }
            });

            expect(input).toHaveValue("");
            expect(input).toBeInvalid();

            // Bypass native HTML validation to test defensive formatting.
            fireEvent.submit(input.closest("form"));

            expect(await screen.findByText("UNAVAILABLE", {
                exact: true
            })).toBeInTheDocument();

            expect(screen.getByText("Incomplete search information."))
                .toBeInTheDocument();

            const summary = container.querySelector(
                ".guide-results-heading p"
            );

            expect(summary).not.toBeNull();

            expect(summary).not.toHaveTextContent(
                /Invalid Date|undefined|null/
            );

            expect(summary).toHaveTextContent("3 guests");

            expect(fetch).toHaveBeenCalledTimes(1);

            expect(screen.queryByRole("button", {
                name: /continue to booking/i
            })).not.toBeInTheDocument();
        }
    );

    
});