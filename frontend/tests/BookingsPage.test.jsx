import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import BookingsPage from "../src/pages/hiker/BookingsPage.jsx";
import { useAuth } from "../src/auth/AuthContext.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
    useAuth: vi.fn()
}));

// Isolate the page from the already-tested booking list component.
vi.mock("../src/components/BookingsList.jsx", () => ({
    default: ({ bookings, hikerId, onBookingUpdated }) => (
        <div data-testid="bookings-list">
            <span data-testid="hiker-id">{hikerId}</span>

            <pre data-testid="bookings-data">
                {JSON.stringify(bookings)}
            </pre>

            <button
                onClick={() => onBookingUpdated({
                    id: 1,
                    numberOfPeople: 5
                })}
            >
                Update first booking
            </button>

            <button
                onClick={() => onBookingUpdated({
                    id: 999,
                    numberOfPeople: 10
                })}
            >
                Update unknown booking
            </button>
        </div>
    )
}));

const USER = {
    id: 10,
    role: "HIKER"
};

const BOOKINGS = [
    {
        id: 1,
        slotId: 20,
        numberOfPeople: 2,
        status: "CONFIRMED"
    },
    {
        id: 2,
        slotId: 21,
        numberOfPeople: 3,
        status: "CONFIRMED"
    }
];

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

function getBookings() {
    return JSON.parse(
        screen.getByTestId("bookings-data").textContent
    );
}

function expectBookingRequest(callNumber, hikerId) {
    expect(fetch).toHaveBeenNthCalledWith(
        callNumber,
        `/api/hikers/${hikerId}/bookings?upcoming=true`,
        {
            method: "GET",
            headers: undefined,
            credentials: "include",
            body: undefined
        }
    );
}

async function renderLoaded(bookings = BOOKINGS) {
    mockResponse(bookings);

    const view = render(<BookingsPage />);

    await screen.findByTestId("bookings-list");

    return view;
}

describe("BookingsPage", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        vi.stubGlobal("fetch", vi.fn());

        useAuth.mockReturnValue({
            user: USER
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // INITIAL LOADING

    it("renders the page and loads the authenticated hiker's bookings", async () => {
        const request = pendingRequest();

        render(<BookingsPage />);

        expect(screen.getByRole("heading", {
            name: "Your Bookings",
            level: 1
        })).toBeInTheDocument();

        expect(screen.getByText(
            "Manage your upcoming stays at the mountain hut"
        )).toBeInTheDocument();

        expect(screen.getByRole("status", {
            name: "Loading your bookings"
        })).toBeInTheDocument();

        expect(screen.queryByTestId("bookings-list"))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectBookingRequest(1, USER.id);

        request.resolve(BOOKINGS);

        expect(await screen.findByTestId("bookings-list"))
            .toBeInTheDocument();

        expect(getBookings()).toEqual(BOOKINGS);

        expect(screen.getByTestId("hiker-id"))
            .toHaveTextContent(String(USER.id));

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("passes an empty booking list when no upcoming bookings exist", async () => {
        await renderLoaded([]);

        expect(getBookings()).toEqual([]);

        expect(screen.getByTestId("hiker-id"))
            .toHaveTextContent(String(USER.id));

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectBookingRequest(1, USER.id);
    });

    // AUTHENTICATION

    it.each([
        null,
        {},
        { id: null }
    ])(
        "does not request bookings without a valid user ID (%j)",
        (user) => {
            useAuth.mockReturnValue({ user });

            render(<BookingsPage />);

            expect(fetch).not.toHaveBeenCalled();

            expect(screen.getByRole("status", {
                name: "Loading your bookings"
            })).toBeInTheDocument();

            expect(screen.queryByTestId("bookings-list"))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();
        }
    );

    it("loads bookings when the authenticated user becomes available", async () => {
        useAuth.mockReturnValue({
            user: null
        });

        const { rerender } = render(<BookingsPage />);

        expect(fetch).not.toHaveBeenCalled();

        mockResponse(BOOKINGS);

        useAuth.mockReturnValue({
            user: USER
        });

        rerender(<BookingsPage />);

        expect(await screen.findByTestId("bookings-list"))
            .toBeInTheDocument();

        expect(getBookings()).toEqual(BOOKINGS);

        expectBookingRequest(1, USER.id);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("does not reload bookings when the user ID remains unchanged", async () => {
        const { rerender } = await renderLoaded();

        useAuth.mockReturnValue({
            user: {
                ...USER,
                firstName: "Mario"
            }
        });

        rerender(<BookingsPage />);

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(getBookings()).toEqual(BOOKINGS);
    });

    it("reloads bookings when the authenticated user changes", async () => {
        const { rerender } = await renderLoaded();

        const newBookings = [
            {
                id: 3,
                slotId: 30,
                numberOfPeople: 4,
                status: "CONFIRMED"
            }
        ];

        const request = pendingRequest();

        useAuth.mockReturnValue({
            user: {
                id: 11,
                role: "HIKER"
            }
        });

        rerender(<BookingsPage />);

        expect(screen.getByRole("status"))
            .toBeInTheDocument();

        expect(screen.queryByTestId("bookings-list"))
            .not.toBeInTheDocument();

        expectBookingRequest(2, 11);

        request.resolve(newBookings);

        await screen.findByTestId("bookings-list");

        expect(getBookings()).toEqual(newBookings);

        expect(screen.getByTestId("hiker-id"))
            .toHaveTextContent("11");

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    // BOOKING UPDATES

    it("updates the matching booking while preserving its other properties", async () => {
        await renderLoaded();

        fireEvent.click(screen.getByRole("button", {
            name: "Update first booking"
        }));

        expect(getBookings()).toEqual([
            {
                ...BOOKINGS[0],
                numberOfPeople: 5
            },
            BOOKINGS[1]
        ]);

        // The page must update its local state without another API request.
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("does not modify existing bookings when the updated ID is unknown", async () => {
        await renderLoaded();

        fireEvent.click(screen.getByRole("button", {
            name: "Update unknown booking"
        }));

        expect(getBookings()).toEqual(BOOKINGS);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("handles booking updates when the booking list is empty", async () => {
        await renderLoaded([]);

        fireEvent.click(screen.getByRole("button", {
            name: "Update first booking"
        }));

        expect(getBookings()).toEqual([]);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // ERROR HANDLING

    it("displays an API error when loading bookings fails", async () => {
        mockResponse({
            error: "Unable to load bookings"
        }, 500);

        render(<BookingsPage />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to load bookings");

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(screen.queryByTestId("bookings-list"))
            .not.toBeInTheDocument();

        expectBookingRequest(1, USER.id);
    });

    it("displays a network error when the request fails", async () => {
        fetch.mockRejectedValueOnce(
            new Error("Network unavailable")
        );

        render(<BookingsPage />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Network unavailable");

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(screen.queryByTestId("bookings-list"))
            .not.toBeInTheDocument();
    });

    it("clears previous errors when loading another user's bookings", async () => {
        mockResponse({
            error: "Unable to load bookings"
        }, 500);

        const { rerender } = render(<BookingsPage />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to load bookings");

        const request = pendingRequest();

        useAuth.mockReturnValue({
            user: {
                id: 11,
                role: "HIKER"
            }
        });

        rerender(<BookingsPage />);

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("status"))
            .toBeInTheDocument();

        request.resolve(BOOKINGS);

        await screen.findByTestId("bookings-list");

        expect(getBookings()).toEqual(BOOKINGS);

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectBookingRequest(2, 11);
    });

    // CONCURRENT REQUESTS

    it.each(["success", "failure"])(
        "ignores an obsolete request ending in %s",
        async (outcome) => {
            const oldRequest = pendingRequest();

            const { rerender } = render(<BookingsPage />);

            const newRequest = pendingRequest();

            useAuth.mockReturnValue({
                user: {
                    id: 11,
                    role: "HIKER"
                }
            });

            rerender(<BookingsPage />);

            expectBookingRequest(1, 10);
            expectBookingRequest(2, 11);

            // Complete the previous request while the current one is pending.
            await act(async () => {
                if (outcome === "success") {
                    oldRequest.resolve(BOOKINGS);
                } else {
                    oldRequest.reject(
                        new Error("Obsolete request failed")
                    );
                }
            });

            // The obsolete request must not affect the current state.
            expect(screen.getByRole("status"))
                .toBeInTheDocument();

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            expect(screen.queryByTestId("bookings-list"))
                .not.toBeInTheDocument();

            const newBookings = [
                {
                    id: 3,
                    numberOfPeople: 6
                }
            ];

            newRequest.resolve(newBookings);

            await screen.findByTestId("bookings-list");

            expect(getBookings()).toEqual(newBookings);

            expect(screen.getByTestId("hiker-id"))
                .toHaveTextContent("11");

            expect(screen.queryByRole("status"))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            expect(fetch).toHaveBeenCalledTimes(2);
        }
    );

    it("preserves current bookings when an older response arrives later", async () => {
        const oldRequest = pendingRequest();

        const { rerender } = render(<BookingsPage />);

        const newBookings = [
            {
                id: 5,
                numberOfPeople: 4
            }
        ];

        mockResponse(newBookings);

        useAuth.mockReturnValue({
            user: {
                id: 11,
                role: "HIKER"
            }
        });

        rerender(<BookingsPage />);

        await screen.findByTestId("bookings-list");

        expect(getBookings()).toEqual(newBookings);

        await act(async () => {
            oldRequest.resolve(BOOKINGS);
        });

        expect(getBookings()).toEqual(newBookings);

        expect(screen.getByTestId("hiker-id"))
            .toHaveTextContent("11");

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    // COMPONENT CLEANUP

    it.each(["success", "failure"])(
        "handles a pending request ending in %s after unmounting",
        async (outcome) => {
            const request = pendingRequest();

            const { unmount, container } = render(<BookingsPage />);

            expect(fetch).toHaveBeenCalledTimes(1);

            unmount();

            await act(async () => {
                if (outcome === "success") {
                    request.resolve(BOOKINGS);
                } else {
                    request.reject(
                        new Error("Request failed after unmount")
                    );
                }
            });

            expect(container).toBeEmptyDOMElement();

            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );
});