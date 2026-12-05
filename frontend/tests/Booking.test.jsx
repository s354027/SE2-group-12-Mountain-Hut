import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Booking from "../src/pages/Booking.jsx";

function validBookingState(overrides = {}) {
    return {
        date: "2099-07-14",
        time: "12:30:00",
        numberOfPeople: 2,
        availability: {
            available: true,
            slotId: 1,
            date: "2099-07-14",
            partySize: 2,
            startTime: "12:00:00",
            duration: 60,
            tables: [
                {
                    id: 1,
                    tableNumber: 3,
                    allocatedSeats: 2
                }
            ]
        },
        ...overrides
    };
}

function renderPage(state = validBookingState()) {
    return render(
        <MemoryRouter
            initialEntries={[{
                pathname: "/booking",
                state
            }]}
        >
            <Routes>
                <Route path="/booking" element={<Booking />} />
                <Route path="/search" element={<h1>Search stub</h1>} />
                <Route path="/bookings" element={<h1>Bookings stub</h1>} />
                <Route
                    path="/change-password"
                    element={<h1>Change password stub</h1>}
                />
            </Routes>
        </MemoryRouter>
    );
}

beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("Booking", () => {
    // Verifies that the selected booking information is correctly displayed.
    it("displays the selected booking details", () => {
        renderPage();

        expect(screen.getByRole("heading", {
            name: "Book a table"
        })).toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "Your selection"
        })).toBeInTheDocument();

        expect(screen.getByText("2099-07-14")).toBeInTheDocument();
        expect(screen.getByText("12:30")).toBeInTheDocument();
        expect(screen.getByText("2 people")).toBeInTheDocument();
        expect(screen.getByText("12:00-13:00")).toBeInTheDocument();
        expect(screen.getByText("Table 3")).toBeInTheDocument();
        expect(screen.getByText("(2 seats)")).toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "Party requirements"
        })).toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Confirm booking"
        })).toBeEnabled();

        expect(screen.queryByRole("alert")).not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Prevents booking without a valid availability selection.
    it("requires an available slot before starting a booking", () => {
        renderPage(null);

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Check availability before starting a booking."
        );

        expect(screen.queryByRole("button", {
            name: "Confirm booking"
        })).not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Allows hikers to add dietary requirements and allergies.
    it("adds and displays dietary requirements and allergies", () => {
        renderPage();

        // Add a dietary requirement.
        fireEvent.click(screen.getByRole("button", {
            name: "Add", exact: true
        }));

        expect(screen.getByRole("dialog")).toBeInTheDocument();

        fireEvent.change(
            screen.getByLabelText("Allergy or dietary requirement"),
            { target: { value: "  Vegetarian meal  " } }
        );

        fireEvent.click(screen.getByRole("button", {
            name: "Save requirement"
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByText("Vegetarian meal")).toBeInTheDocument();
        expect(screen.getByText("Diet", { exact: true })).toBeInTheDocument();

        // Add an allergy.
        fireEvent.click(screen.getByRole("button", {
            name: "Add", exact: true
        }));

        fireEvent.change(
            screen.getByLabelText("Allergy or dietary requirement"),
            { target: { value: "Peanut allergy" } }
        );

        fireEvent.click(screen.getByRole("checkbox", {
            name: "This is an allergy"
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Save requirement"
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByText("Peanut allergy")).toBeInTheDocument();
        expect(screen.getByText("Allergy", { exact: true })).toBeInTheDocument();

        // The previous requirement must remain unchanged.
        expect(screen.getByText("Vegetarian meal")).toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Allows hikers to edit and remove individual requirements.
    it("edits and removes dietary requirements independently", () => {
        renderPage(validBookingState({
            partyRequirements: [
                {
                    description: "Vegetarian meal",
                    allergies: false
                },
                {
                    description: "Peanut allergy",
                    allergies: true
                }
            ]
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Edit requirement: Vegetarian meal"
        }));

        expect(screen.getByRole("heading", {
            name: "Edit requirement"
        })).toBeInTheDocument();

        const description = screen.getByLabelText(
            "Allergy or dietary requirement"
        );

        const allergyCheckbox = screen.getByRole("checkbox", {
            name: "This is an allergy"
        });

        // Existing values must be loaded into the modal.
        expect(description).toHaveValue("Vegetarian meal");
        expect(allergyCheckbox).not.toBeChecked();

        fireEvent.change(description, {
            target: { value: "Milk allergy" }
        });

        fireEvent.click(allergyCheckbox);

        fireEvent.click(screen.getByRole("button", {
            name: "Save requirement"
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.queryByText("Vegetarian meal")).not.toBeInTheDocument();
        expect(screen.getByText("Milk allergy")).toBeInTheDocument();
        expect(screen.getByText("Peanut allergy")).toBeInTheDocument();

        expect(screen.getAllByText("Allergy", {
            exact: true
        })).toHaveLength(2);

        // Remove only the edited requirement.
        fireEvent.click(screen.getByRole("button", {
            name: "Remove requirement: Milk allergy"
        }));

        expect(screen.queryByText("Milk allergy")).not.toBeInTheDocument();
        expect(screen.getByText("Peanut allergy")).toBeInTheDocument();

        // Remove the remaining requirement.
        fireEvent.click(screen.getByRole("button", {
            name: "Remove requirement: Peanut allergy"
        }));

        expect(screen.queryByText("Peanut allergy")).not.toBeInTheDocument();
        expect(screen.queryByRole("list")).not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Prevents empty or whitespace-only dietary requirements.
    it("rejects empty and whitespace-only requirements", () => {
        renderPage();

        fireEvent.click(screen.getByRole("button", {
            name: "Add", exact: true
        }));

        const description = screen.getByLabelText(
            "Allergy or dietary requirement"
        );

        const saveButton = screen.getByRole("button", {
            name: "Save requirement"
        });

        expect(description).toHaveValue("");
        expect(saveButton).toBeDisabled();

        fireEvent.change(description, {
            target: { value: "   " }
        });

        expect(saveButton).toBeDisabled();

        // Verify validation even if form submission is triggered directly.
        fireEvent.submit(description.closest("form"));

        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(screen.queryByRole("list")).not.toBeInTheDocument();

        fireEvent.change(description, {
            target: { value: "Gluten-free meal" }
        });

        expect(saveButton).toBeEnabled();

        fireEvent.click(saveButton);

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByText("Gluten-free meal")).toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Discards unsaved changes when the requirements modal is closed.
    it("preserves existing requirements when editing is cancelled", () => {
        renderPage(validBookingState({
            partyRequirements: [
                {
                    description: "Vegetarian meal",
                    allergies: false
                }
            ]
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Edit requirement: Vegetarian meal"
        }));

        fireEvent.change(
            screen.getByLabelText("Allergy or dietary requirement"),
            { target: { value: "Peanut allergy" } }
        );

        fireEvent.click(screen.getByRole("checkbox", {
            name: "This is an allergy"
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Cancel", exact: true
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByText("Vegetarian meal")).toBeInTheDocument();
        expect(screen.getByText("Diet", { exact: true })).toBeInTheDocument();
        expect(screen.queryByText("Peanut allergy")).not.toBeInTheDocument();

        // Reopen the modal and verify that unsaved changes were discarded.
        fireEvent.click(screen.getByRole("button", {
            name: "Edit requirement: Vegetarian meal"
        }));

        expect(screen.getByLabelText(
            "Allergy or dietary requirement"
        )).toHaveValue("Vegetarian meal");

        expect(screen.getByRole("checkbox", {
            name: "This is an allergy"
        })).not.toBeChecked();

        // Close the modal using the close button.
        fireEvent.click(screen.getByRole("button", {
            name: "Close", exact: true
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // A new requirement must start with empty default values.
        fireEvent.click(screen.getByRole("button", {
            name: "Add", exact: true
        }));

        expect(screen.getByLabelText(
            "Allergy or dietary requirement"
        )).toHaveValue("");

        expect(screen.getByRole("checkbox", {
            name: "This is an allergy"
        })).not.toBeChecked();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Submits the booking and displays the successful confirmation.
    it("confirms a booking and displays the success page", async () => {
        const requirements = [
            {
                description: "Peanut allergy",
                allergies: true
            }
        ];

        fetch.mockResolvedValueOnce({
            ok: true,
            status: 201,
            json: async () => ({
                id: 1,
                dietaryRequirements: requirements
            })
        });

        renderPage(validBookingState({
            partyRequirements: requirements
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Confirm booking"
        }));

        expect(screen.getByRole("dialog")).toBeInTheDocument();

        // Opening the confirmation dialog must not submit the booking.
        expect(fetch).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", {
            name: "Continue", exact: true
        }));

        await waitFor(() => {
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        expect(fetch).toHaveBeenCalledWith("/api/bookings", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify({
                slotId: 1,
                numberOfPeople: 2,
                dietaryRequirements: requirements
            })
        });

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        expect(screen.getByText(
            "Your table has been reserved successfully. You will receive a confirmation email."
        )).toBeInTheDocument();

        expect(screen.getByText("Peanut allergy")).toBeInTheDocument();

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Confirmed requirements must no longer be editable.
        expect(screen.queryByRole("button", {
            name: "Add", exact: true
        })).not.toBeInTheDocument();

        expect(screen.queryByRole("button", {
            name: "Edit requirement: Peanut allergy"
        })).not.toBeInTheDocument();

        expect(screen.queryByRole("button", {
            name: "Remove requirement: Peanut allergy"
        })).not.toBeInTheDocument();

        expect(screen.queryByRole("button", {
            name: "Confirm booking"
        })).not.toBeInTheDocument();

        // Navigate to the user's bookings.
        fireEvent.click(screen.getByRole("button", {
            name: "View your bookings"
        }));

        expect(screen.getByRole("heading", {
            name: "Bookings stub"
        })).toBeInTheDocument();
    });

    // Allows users to dismiss the confirmation without submitting a booking.
    it("cancels the booking confirmation without sending a request", () => {
        renderPage();

        fireEvent.click(screen.getByRole("button", {
            name: "Confirm booking"
        }));

        expect(screen.getByRole("dialog")).toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "Confirm your booking"
        })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", {
            name: "Cancel", exact: true
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(fetch).not.toHaveBeenCalled();

        // Reopen the confirmation dialog.
        fireEvent.click(screen.getByRole("button", {
            name: "Confirm booking"
        }));

        expect(screen.getByRole("dialog")).toBeInTheDocument();

        // Dismiss the dialog using the close button.
        fireEvent.click(screen.getByRole("button", {
            name: "Close", exact: true
        }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "Book a table"
        })).toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Confirm booking"
        })).toBeEnabled();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Displays the appropriate message when a booking request fails.
    it.each([
        [
            409,
            "Hiker already has a booking for this slot",
            "You already have a booking for this time slot."
        ],
        [
            409,
            "Selected allocation is no longer available",
            "Sorry, the selected table allocation is no longer available. Please check availability again."
        ],
        [
            500,
            "Internal server error",
            "Internal server error"
        ]
    ])(
        "handles booking error %s: %s",
        async (status, error, expectedMessage) => {
            fetch.mockResolvedValueOnce({
                ok: false,
                status,
                json: async () => ({ error })
            });

            renderPage();

            fireEvent.click(screen.getByRole("button", {
                name: "Confirm booking"
            }));

            fireEvent.click(screen.getByRole("button", {
                name: "Continue", exact: true
            }));

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(expectedMessage);

            expect(screen.getByRole("heading", {
                name: "Book a table"
            })).toBeInTheDocument();

            expect(screen.getByRole("button", {
                name: "Confirm booking"
            })).toBeEnabled();

            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );

    // Redirects users who must complete a mandatory password change.
    it("redirects to change password when required", async () => {
        fetch.mockResolvedValueOnce({
            ok: false,
            status: 403,
            json: async () => ({
                error: "You must change your password before continuing",
                code: "PASSWORD_CHANGE_REQUIRED"
            })
        });

        renderPage();

        fireEvent.click(screen.getByRole("button", {
            name: "Confirm booking"
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Continue", exact: true
        }));

        expect(await screen.findByRole("heading", {
            name: "Change password stub"
        })).toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // Disables booking submission while the request is pending.
    it("disables booking submission while waiting for the server", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        const requirements = [
            {
                description: "Vegetarian meal",
                allergies: false
            }
        ];

        renderPage(validBookingState({
            partyRequirements: requirements
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Confirm booking"
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Continue", exact: true
        }));

        const submittingButton = screen.getByRole("button", {
            name: "Booking..."
        });

        expect(submittingButton).toBeDisabled();

        fireEvent.click(submittingButton);

        expect(fetch).toHaveBeenCalledTimes(1);

        resolveRequest({
            ok: true,
            status: 201,
            json: async () => ({ id: 1 })
        });

        expect(await screen.findByRole("heading", {
            name: "Booking confirmed"
        })).toBeInTheDocument();

        // Preserve local requirements when the response omits them.
        expect(screen.getByText("Vegetarian meal"))
            .toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // Allows users to change their selected availability.
    it("returns to the availability search without submitting", () => {
        renderPage();

        fireEvent.click(screen.getByRole("button", {
            name: "Change availability"
        }));

        expect(screen.getByRole("heading", {
            name: "Search stub"
        })).toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Handles missing arrival times and invalid slot durations.
    it("displays fallback values when timing information is missing", () => {
        const state = validBookingState();

        state.time = undefined;
        state.availability.duration = undefined;

        renderPage(state);

        expect(screen.getByText("Not available", {
            exact: true
        })).toBeInTheDocument();

        expect(screen.getByText("12:00-Not available")).toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Handles singular labels and alternative availability information.
    it("displays a single guest and an explicit slot end time", () => {
        const state = validBookingState({
            numberOfPeople: 1
        });

        state.availability.date = undefined;
        state.availability.partySize = undefined;
        state.availability.endTime = "13:30:00";

        state.availability.tables = [
            {
                id: 1,
                tableNumber: 3,
                allocatedSeats: 1
            }
        ];

        renderPage(state);

        expect(screen.getByText("2099-07-14")).toBeInTheDocument();

        expect(screen.getByText("1 person")).toBeInTheDocument();

        expect(screen.getByText("(1 seat)")).toBeInTheDocument();

        expect(screen.getByText("12:00-13:30")).toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
    });

    // Restores an already confirmed booking without submitting it again.
    it.each([
        [
            true,
            "Your table has been reserved successfully. You will receive a confirmation email."
        ],
        [
            "Booking successfully restored.",
            "Booking successfully restored."
        ]
    ])(
        "restores booking confirmation from navigation state (%s)",
        (confirmed, expectedMessage) => {
            renderPage(validBookingState({ confirmed }));

            expect(screen.getByRole("heading", {
                name: "Booking confirmed"
            })).toBeInTheDocument();

            expect(screen.getByText(expectedMessage))
                .toBeInTheDocument();

            expect(screen.getByRole("button", {
                name: "View your bookings"
            })).toBeInTheDocument();

            expect(screen.queryByRole("button", {
                name: "Confirm booking"
            })).not.toBeInTheDocument();

            expect(screen.queryByRole("button", {
                name: "Add", exact: true
            })).not.toBeInTheDocument();

            expect(fetch).not.toHaveBeenCalled();
        }
    );
});