import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import HikeArrivalConfirmation from "../src/components/HikeArrivalConfirmation.jsx";

const HIKE = {
    id: 1,
    destination: "Rifugio Quintino Sella",
    status: "ONGOING"
};

const RETURNED_HIKE = {
    ...HIKE,
    status: "RETURNED",
    actualReturnTime: "2099-07-14T17:00:00.000Z"
};

const onHikeUpdated = vi.fn();

const VERIFICATION_ERROR =
    "Could not verify the updated hike status. Please refresh the page.";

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

function renderComponent(hike = HIKE) {
    const view = render(
        <HikeArrivalConfirmation
            hike={hike}
            onHikeUpdated={onHikeUpdated}
        />
    );

    const dialog = view.container.querySelector("dialog");

    // Provide dialog methods not implemented by jsdom.
    if (dialog) {
        dialog.showModal = vi.fn(function () {
            this.setAttribute("open", "");
        });

        dialog.close = vi.fn(function () {
            this.removeAttribute("open");
        });
    }

    return {
        ...view,
        dialog
    };
}

function openConfirmation() {
    fireEvent.click(screen.getByRole("button", {
        name: "Confirm safe arrival",
        exact: true
    }));

    return screen.getByRole("dialog");
}

function confirmArrival() {
    fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
            name: "Confirm arrival",
            exact: true
        })
    );
}

function cancelConfirmation() {
    fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
            name: "Cancel"
        })
    );
}

function expectArrivalRequest(callNumber = 1) {
    expect(fetch).toHaveBeenNthCalledWith(
        callNumber,
        "/api/hikes/1/close",
        {
            method: "PATCH",
            headers: undefined,
            credentials: "include",
            body: undefined
        }
    );
}

describe("HikeArrivalConfirmation", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
        onHikeUpdated.mockClear();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // INITIAL RENDER

    it("renders the confirmation button for an ongoing hike", () => {
        const { dialog } = renderComponent();

        expect(screen.getByRole("button", {
            name: "Confirm safe arrival"
        })).toBeEnabled();

        expect(dialog).not.toHaveAttribute("open");

        expect(screen.queryByRole("dialog"))
            .not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    it("renders nothing for a returned hike", () => {
        const { container } = renderComponent(RETURNED_HIKE);

        expect(container).toBeEmptyDOMElement();

        expect(fetch).not.toHaveBeenCalled();
        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    // CONFIRMATION DIALOG

    it("opens the confirmation dialog and displays the hike destination", () => {
        const { dialog } = renderComponent();

        openConfirmation();

        expect(dialog.showModal).toHaveBeenCalledTimes(1);

        expect(dialog).toHaveAttribute("open");

        expect(dialog).toHaveAccessibleName(
            "Confirm safe arrival"
        );

        expect(dialog).toHaveAccessibleDescription(
            "Have you safely returned from this hike? Confirming will mark your hike as returned."
        );

        expect(within(dialog).getByText("Destination"))
            .toBeInTheDocument();

        expect(within(dialog).getByText(HIKE.destination))
            .toBeInTheDocument();

        expect(within(dialog).getByRole("button", {
            name: "Confirm arrival"
        })).toBeEnabled();

        expect(within(dialog).getByRole("button", {
            name: "Cancel"
        })).toBeEnabled();

        expect(fetch).not.toHaveBeenCalled();
    });

    it("closes the confirmation dialog without modifying the hike", () => {
        const { dialog } = renderComponent();

        openConfirmation();
        cancelConfirmation();

        expect(dialog.close).toHaveBeenCalledTimes(1);

        expect(dialog).not.toHaveAttribute("open");

        expect(screen.queryByRole("dialog"))
            .not.toBeInTheDocument();

        expect(fetch).not.toHaveBeenCalled();
        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    it("allows native dialog cancellation when no request is pending", () => {
        const { dialog } = renderComponent();

        openConfirmation();

        const cancelEvent = new Event("cancel", {
            bubbles: true,
            cancelable: true
        });

        fireEvent(dialog, cancelEvent);

        expect(cancelEvent.defaultPrevented).toBe(false);

        expect(fetch).not.toHaveBeenCalled();
    });

    // SUCCESSFUL CONFIRMATION

    it("confirms safe arrival and notifies the parent component", async () => {
        mockResponse(RETURNED_HIKE);

        const { dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        await waitFor(() => {
            expect(onHikeUpdated)
                .toHaveBeenCalledExactlyOnceWith(RETURNED_HIKE);
        });

        expectArrivalRequest();

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(dialog.close).toHaveBeenCalledTimes(1);

        expect(dialog).not.toHaveAttribute("open");

        expect(screen.queryByRole("dialog"))
            .not.toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();
    });

    // PENDING CONFIRMATION

    it("prevents duplicate submissions and cancellation while confirming", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        const { dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        const confirmButton = within(dialog).getByRole("button", {
            name: "Confirming..."
        });

        const cancelButton = within(dialog).getByRole("button", {
            name: "Cancel"
        });

        expect(confirmButton).toBeDisabled();
        expect(cancelButton).toBeDisabled();

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(onHikeUpdated).not.toHaveBeenCalled();

        // Disabled buttons must prevent further user actions.
        fireEvent.click(confirmButton);
        fireEvent.click(cancelButton);

        expect(fetch).toHaveBeenCalledTimes(1);
        expect(dialog.close).not.toHaveBeenCalled();

        // Prevent native dialog cancellation, such as Escape.
        const cancelEvent = new Event("cancel", {
            bubbles: true,
            cancelable: true
        });

        fireEvent(dialog, cancelEvent);

        expect(cancelEvent.defaultPrevented).toBe(true);

        expect(dialog).toHaveAttribute("open");

        resolveRequest(response(RETURNED_HIKE));

        await waitFor(() => {
            expect(onHikeUpdated)
                .toHaveBeenCalledExactlyOnceWith(RETURNED_HIKE);
        });

        expect(dialog.close).toHaveBeenCalledTimes(1);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // RESPONSE VALIDATION

    it.each([
        ["missing response", null],
        ["missing hike ID", { status: "RETURNED" }],
        ["incorrect hike ID", { id: 999, status: "RETURNED" }],
        ["incorrect hike status", { id: 1, status: "ONGOING" }],
        ["missing hike status", { id: 1 }]
    ])(
        "rejects a successful HTTP response with %s",
        async (_description, data) => {
            mockResponse(data);

            const { dialog } = renderComponent();

            openConfirmation();
            confirmArrival();

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(VERIFICATION_ERROR);

            expect(dialog).toHaveAttribute("open");

            expect(dialog.close).not.toHaveBeenCalled();

            expect(onHikeUpdated).not.toHaveBeenCalled();

            expect(within(dialog).getByRole("button", {
                name: "Confirm arrival"
            })).toBeEnabled();

            expect(within(dialog).getByRole("button", {
                name: "Cancel"
            })).toBeEnabled();

            expectArrivalRequest();

            expect(fetch).toHaveBeenCalledTimes(1);
        }
    );

    // API ERRORS

    it.each([
        [403, "You cannot close another user's hike"],
        [404, "Hike not found"],
        [409, "Hike has already been closed"],
        [500, "Internal server error"]
    ])(
        "displays the backend error for HTTP status %s",
        async (status, message) => {
            mockResponse({
                error: message
            }, status);

            const { dialog } = renderComponent();

            openConfirmation();
            confirmArrival();

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(message);

            expect(dialog).toHaveAttribute("open");

            expect(dialog.close).not.toHaveBeenCalled();

            expect(onHikeUpdated).not.toHaveBeenCalled();

            expect(within(dialog).getByRole("button", {
                name: "Confirm arrival"
            })).toBeEnabled();

            expect(within(dialog).getByRole("button", {
                name: "Cancel"
            })).toBeEnabled();

            expectArrivalRequest();
        }
    );

    it("displays a fallback error when the request has no message", async () => {
        fetch.mockRejectedValueOnce({});

        const { dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent(
                "Unable to confirm safe arrival."
            );

        expect(dialog).toHaveAttribute("open");

        expect(onHikeUpdated).not.toHaveBeenCalled();

        expect(within(dialog).getByRole("button", {
            name: "Confirm arrival"
        })).toBeEnabled();
    });

    // RETRY

    it("clears previous errors and allows retrying confirmation", async () => {
        mockResponse({
            error: "Temporary server error"
        }, 500);

        const { dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Temporary server error");

        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        confirmArrival();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(within(dialog).getByRole("button", {
            name: "Confirming..."
        })).toBeDisabled();

        expect(onHikeUpdated).not.toHaveBeenCalled();

        resolveRequest(response(RETURNED_HIKE));

        await waitFor(() => {
            expect(onHikeUpdated)
                .toHaveBeenCalledExactlyOnceWith(RETURNED_HIKE);
        });

        expectArrivalRequest(1);
        expectArrivalRequest(2);

        expect(fetch).toHaveBeenCalledTimes(2);

        expect(dialog.close).toHaveBeenCalledTimes(1);
    });

    it("clears previous errors when reopening the confirmation dialog", async () => {
        mockResponse({
            error: "Temporary server error"
        }, 500);

        const { dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Temporary server error");

        cancelConfirmation();

        expect(dialog).not.toHaveAttribute("open");

        openConfirmation();

        expect(dialog).toHaveAttribute("open");

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(dialog.showModal).toHaveBeenCalledTimes(2);

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    // COMPONENT UPDATES

    it("removes the confirmation action when the hike becomes returned", () => {
        const { rerender, container } = renderComponent();

        expect(screen.getByRole("button", {
            name: "Confirm safe arrival"
        })).toBeInTheDocument();

        rerender(
            <HikeArrivalConfirmation
                hike={RETURNED_HIKE}
                onHikeUpdated={onHikeUpdated}
            />
        );

        expect(container).toBeEmptyDOMElement();

        expect(fetch).not.toHaveBeenCalled();
    });

    // COMPONENT CLEANUP

    it("handles a successful response after the dialog has been unmounted", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        const { unmount, dialog } = renderComponent();

        openConfirmation();
        confirmArrival();

        unmount();

        await act(async () => {
            resolveRequest(response(RETURNED_HIKE));
        });

        // The detached dialog must not be accessed.
        expect(dialog.close).not.toHaveBeenCalled();

        expect(onHikeUpdated)
            .toHaveBeenCalledExactlyOnceWith(RETURNED_HIKE);

        expect(fetch).toHaveBeenCalledTimes(1);
    });
});