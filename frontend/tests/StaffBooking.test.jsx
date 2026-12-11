import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import StaffBooking from "../src/pages/StaffBooking.jsx";

function renderStaffBooking() {
    return render(
        <MemoryRouter>
            <StaffBooking />
        </MemoryRouter>,
    );
}

function mockResponse(data, status = 200) {
    fetch.mockResolvedValueOnce({
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    });
}

function availableResult(overrides = {}) {
    return {
        available: true,
        slotId: 1,
        startTime: "12:30:00",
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

function fillSearch({
    date = "2099-07-14",
    time = "12:30",
    partySize = "3"
} = {}) {
    fireEvent.change(screen.getByLabelText("Date"), {
        target: { value: date }
    });

    fireEvent.change(screen.getByLabelText("Arrival time"), {
        target: { value: time }
    });

    fireEvent.change(screen.getByLabelText("Number of people"), {
        target: { value: partySize }
    });
}

function checkAvailability() {
    fireEvent.click(screen.getByRole("button", {
        name: "Check availability"
    }));
}

async function prepareAvailableBooking(overrides = {}) {
    mockResponse(availableResult(overrides));

    renderStaffBooking();

    fillSearch();
    checkAvailability();

    await screen.findByRole("heading", {
        name: "2. Hiker information"
    });
}

function fillHiker(name = "Luca") {
    fireEvent.click(screen.getByRole("tab", {
        name: "Quick entry"
    }));

    fireEvent.change(screen.getByLabelText("Name *"), {
        target: { value: name }
    });
}

function confirmBooking() {
    fireEvent.click(screen.getByRole("button", {
        name: "Confirm staff booking"
    }));
}

function addRequirement(description, allergies = false) {
    fireEvent.click(screen.getByRole("button", {
        name: "Add requirement"
    }));

    const dialog = screen.getByRole("dialog");

    fireEvent.change(
        within(dialog).getByLabelText("Allergy or dietary requirement"),
        { target: { value: description } }
    );

    if (allergies) {
        fireEvent.click(
            within(dialog).getByLabelText("This is an allergy")
        );
    }

    fireEvent.click(within(dialog).getByRole("button", {
        name: "Save requirement"
    }));
}

describe("StaffBooking", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // INITIAL RENDER

    it("renders the initial form with correct default values", () => {
        renderStaffBooking();

        expect(screen.getByRole("heading", {
            name: "Reserve for a hiker"
        })).toBeInTheDocument();

        const dateInput = screen.getByLabelText("Date");

        expect(dateInput).toHaveValue(
            dateInput.getAttribute("min")
        );

        expect(screen.getByLabelText("Arrival time"))
            .toHaveValue("12:00");

        const partyInput = screen.getByLabelText("Number of people");

        expect(partyInput).toHaveValue("2");

        expect(within(partyInput).getAllByRole("option"))
            .toHaveLength(12);

        expect(screen.queryByRole("heading", {
            name: "2. Hiker information"
        })).not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // AVAILABILITY

    it("checks availability and displays allocated tables", async () => {
        await prepareAvailableBooking();

        expect(fetch).toHaveBeenCalledWith(
            "/api/availability?date=2099-07-14&startTime=12%3A30&partySize=3",
            {
                method: "GET",
                headers: undefined,
                credentials: "include",
                body: undefined
            }
        );

        expect(screen.getByText("Available — 12:30"))
            .toBeInTheDocument();

        expect(screen.getByText("3 guests · 2099-07-14"))
            .toBeInTheDocument();

        expect(screen.getByText(
            "Tables: #3 (2 seats), #4 (1 seats)"
        )).toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "3. Dietary requirements"
        })).toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Confirm staff booking"
        })).toBeDisabled();
    });

    it.each([
        { startTime: undefined, tables: undefined },
        { startTime: "", tables: [] }
    ])(
        "handles availability without complete table details (%j)",
        async (overrides) => {
            mockResponse(availableResult(overrides));

            renderStaffBooking();

            fillSearch({
                time: "19:00",
                partySize: "1"
            });

            checkAvailability();

            expect(await screen.findByText("Available — 19:00"))
                .toBeInTheDocument();

            expect(screen.getByText("1 guest · 2099-07-14"))
                .toBeInTheDocument();

            expect(screen.queryByText(/Tables:/))
                .not.toBeInTheDocument();
        }
    );

    it("displays unavailable results without showing the booking form", async () => {
        mockResponse({
            available: false
        });

        renderStaffBooking();

        fillSearch();
        checkAvailability();

        expect(await screen.findByText(
            "No suitable table is available. Try another time or date."
        )).toBeInTheDocument();

        expect(screen.queryByRole("heading", {
            name: "2. Hiker information"
        })).not.toBeInTheDocument();

        expect(screen.queryByRole("button", {
            name: "Confirm staff booking"
        })).not.toBeInTheDocument();
    });

    it.each([
        ["Date", "2099-07-15"],
        ["Arrival time", "19:00"],
        ["Number of people", "4"]
    ])(
        "invalidates availability when %s changes",
        async (field, newValue) => {
            await prepareAvailableBooking();

            fireEvent.change(screen.getByLabelText(field), {
                target: { value: newValue }
            });

            expect(screen.queryByText(/Available —/))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("heading", {
                name: "2. Hiker information"
            })).not.toBeInTheDocument();

            expect(screen.getByLabelText(field))
                .toHaveValue(newValue);

            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );

    it("displays an API error when availability checking fails", async () => {
        mockResponse({
            error: "Availability service unavailable"
        }, 500);

        renderStaffBooking();

        checkAvailability();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Availability service unavailable");

        expect(screen.getByRole("button", {
            name: "Check availability"
        })).toBeEnabled();

        // Changing a search parameter removes the previous error.
        fireEvent.change(screen.getByLabelText("Arrival time"), {
            target: { value: "19:00" }
        });

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();
    });

    it("displays a fallback availability error", async () => {
        fetch.mockRejectedValueOnce({});

        renderStaffBooking();

        checkAvailability();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Could not check availability.");
    });

    it("disables the availability button while checking", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        renderStaffBooking();

        checkAvailability();

        expect(screen.getByRole("button", {
            name: "Checking..."
        })).toBeDisabled();

        resolveRequest({
            ok: true,
            status: 200,
            json: async () => availableResult()
        });

        expect(await screen.findByText("Available — 12:30"))
            .toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Check availability"
        })).toBeEnabled();
    });

    // BOOKING VALIDATION

    it("prevents booking without a valid slot identifier", async () => {
        await prepareAvailableBooking({
            slotId: null
        });

        fillHiker();
        confirmBooking();

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Please check availability and select an available slot first."
        );

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("prevents booking without hiker information", async () => {
        await prepareAvailableBooking();

        const button = screen.getByRole("button", {
            name: "Confirm staff booking"
        });

        expect(button).toBeDisabled();

        // Bypass the disabled button to verify defensive validation.
        fireEvent.submit(button.closest("form"));

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Please complete the hiker information first."
        );

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // DIETARY REQUIREMENTS

    it("allows adding, editing and removing dietary requirements", async () => {
        await prepareAvailableBooking();

        addRequirement("Vegetarian meal");
        addRequirement("Peanut allergy", true);

        expect(screen.getByText("Vegetarian meal"))
            .toBeInTheDocument();

        expect(screen.getByText("Peanut allergy"))
            .toBeInTheDocument();

        expect(screen.getByText("Allergy"))
            .toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", {
            name: "Edit requirement: Vegetarian meal"
        }));

        const dialog = screen.getByRole("dialog");

        expect(within(dialog).getByLabelText(
            "Allergy or dietary requirement"
        )).toHaveValue("Vegetarian meal");

        fireEvent.change(within(dialog).getByLabelText(
            "Allergy or dietary requirement"
        ), {
            target: { value: "Vegan meal" }
        });

        fireEvent.click(within(dialog).getByRole("button", {
            name: "Save requirement"
        }));

        expect(screen.getByText("Vegan meal"))
            .toBeInTheDocument();

        expect(screen.queryByText("Vegetarian meal"))
            .not.toBeInTheDocument();

        expect(screen.getByText("Peanut allergy"))
            .toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", {
            name: "Remove requirement: Peanut allergy"
        }));

        expect(screen.queryByText("Peanut allergy"))
            .not.toBeInTheDocument();

        expect(screen.getByText("Vegan meal"))
            .toBeInTheDocument();

        // Verify that the final requirements are sent to the backend.
        fillHiker();

        mockResponse({ id: 42 }, 201);

        confirmBooking();

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        const [, request] = fetch.mock.calls[1];

        expect(JSON.parse(request.body).dietaryRequirements)
            .toEqual([
                {
                    description: "Vegan meal",
                    allergies: false
                }
            ]);
    });

    it("closes the requirement modal without saving changes", async () => {
        await prepareAvailableBooking();

        addRequirement("Vegetarian meal");

        fireEvent.click(screen.getByRole("button", {
            name: "Edit requirement: Vegetarian meal"
        }));

        const dialog = screen.getByRole("dialog");

        fireEvent.change(within(dialog).getByLabelText(
            "Allergy or dietary requirement"
        ), {
            target: { value: "Vegan meal" }
        });

        fireEvent.click(within(dialog).getByRole("button", {
            name: "Cancel"
        }));

        expect(screen.queryByRole("dialog"))
            .not.toBeInTheDocument();

        expect(screen.getByText("Vegetarian meal"))
            .toBeInTheDocument();

        expect(screen.queryByText("Vegan meal"))
            .not.toBeInTheDocument();

        // Reopening the modal must not retain the editing index.
        addRequirement("Gluten-free meal");

        expect(screen.getByText("Vegetarian meal"))
            .toBeInTheDocument();

        expect(screen.getByText("Gluten-free meal"))
            .toBeInTheDocument();
    });

    // SUCCESSFUL BOOKING

    it("creates a staff booking with the correct API payload", async () => {
        await prepareAvailableBooking();

        fillHiker();

        addRequirement("Peanut allergy", true);

        mockResponse({
            id: 42
        }, 201);

        confirmBooking();

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        expect(fetch).toHaveBeenNthCalledWith(
            2,
            "/api/bookings/staff",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                credentials: "include",
                body: JSON.stringify({
                    slotId: 1,
                    numberOfPeople: 3,
                    dietaryRequirements: [
                        {
                            description: "Peanut allergy",
                            allergies: true
                        }
                    ],
                    hiker: {
                        mode: "QUICK",
                        firstName: "Luca"
                    }
                })
            }
        );

        expect(screen.getByText("42"))
            .toBeInTheDocument();

        expect(screen.queryByText(
            "Temporary password for the hiker"
        )).not.toBeInTheDocument();
    });

    it.each([
        {
            response: {
                booking: { id: 43 },
                temporaryPassword: "temporary123"
            },
            reference: "43",
            password: "temporary123"
        },
        {
            response: {
                id: 44,
                generatedPassword: "generated123"
            },
            reference: "44",
            password: "generated123"
        },
        {
            response: {
                id: 45,
                password: "password123"
            },
            reference: "45",
            password: "password123"
        }
    ])(
        "displays booking reference and temporary password ($reference)",
        async ({ response, reference, password }) => {
            await prepareAvailableBooking();

            fillHiker();

            mockResponse(response, 201);

            confirmBooking();

            expect(await screen.findByRole("heading", {
                name: "Booking confirmed"
            })).toBeInTheDocument();

            expect(screen.getByText(reference))
                .toBeInTheDocument();

            expect(screen.getByText(
                "Temporary password for the hiker"
            )).toBeInTheDocument();

            expect(screen.getByText(password))
                .toBeInTheDocument();
        }
    );

    it("handles a confirmation without optional booking details", async () => {
        await prepareAvailableBooking();

        fillHiker();

        mockResponse({}, 201);

        confirmBooking();

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        expect(screen.queryByText(/Booking reference:/))
            .not.toBeInTheDocument();

        expect(screen.queryByText(
            "Temporary password for the hiker"
        )).not.toBeInTheDocument();
    });

    it("disables booking submission while the request is pending", async () => {
        await prepareAvailableBooking();

        fillHiker();

        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        confirmBooking();

        expect(screen.getByRole("button", {
            name: "Creating booking..."
        })).toBeDisabled();

        resolveRequest({
            ok: true,
            status: 201,
            json: async () => ({ id: 42 })
        });

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    // BOOKING ERRORS

    it("invalidates availability when booking returns a conflict", async () => {
        await prepareAvailableBooking();

        fillHiker();

        mockResponse({
            error: "Booking conflict"
        }, 409);

        confirmBooking();

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "This slot is no longer available or conflicts with an existing booking. Check availability again."
        );

        expect(screen.queryByText(/Available —/))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("button", {
            name: "Confirm staff booking"
        })).not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Check availability"
        })).toBeEnabled();
    });

    it("displays booking errors and allows retrying", async () => {
        await prepareAvailableBooking();

        fillHiker();

        mockResponse({
            error: "Unable to contact booking service"
        }, 500);

        confirmBooking();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to contact booking service");

        expect(screen.getByRole("button", {
            name: "Confirm staff booking"
        })).toBeEnabled();

        mockResponse({ id: 42 }, 201);

        confirmBooking();

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();
    });

    it("displays a fallback booking error", async () => {
        await prepareAvailableBooking();

        fillHiker();

        fetch.mockRejectedValueOnce({});

        confirmBooking();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to create the booking.");

        expect(screen.getByRole("button", {
            name: "Confirm staff booking"
        })).toBeEnabled();
    });

    // RESET

    it("resets booking information when creating another reservation", async () => {
        await prepareAvailableBooking();

        fillHiker();

        addRequirement("Vegetarian meal");

        mockResponse({
            id: 42,
            temporaryPassword: "temporary123"
        }, 201);

        confirmBooking();

        await screen.findByRole("heading", {
            name: "Booking confirmed"
        });

        fireEvent.click(screen.getByRole("button", {
            name: "Create another booking"
        }));

        expect(screen.queryByRole("heading", {
            name: "Booking confirmed"
        })).not.toBeInTheDocument();

        expect(screen.queryByText("temporary123"))
            .not.toBeInTheDocument();

        expect(screen.queryByText(/Available —/))
            .not.toBeInTheDocument();

        // Start a new availability search.
        mockResponse(availableResult());

        checkAvailability();

        await screen.findByRole("heading", {
            name: "2. Hiker information"
        });

        expect(screen.queryByText("Vegetarian meal"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("tab", {
            name: "Existing hiker"
        })).toHaveAttribute("aria-selected", "true");

        expect(screen.getByRole("button", {
            name: "Confirm staff booking"
        })).toBeDisabled();
    });
});