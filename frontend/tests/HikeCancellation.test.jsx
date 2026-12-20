// MH-156: a hiker can cancel a hike that has not started yet
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import HikeCancellation, { isHikeNotStarted } from "../src/components/HikeCancellation.jsx";

const HOUR = 60 * 60 * 1000;

function hike(overrides = {}) {
    return {
        id: 1,
        destination: "Rifugio Quintino Sella",
        status: "ONGOING",
        departureTime: new Date(Date.now() + 2 * HOUR).toISOString(),
        expectedReturnTime: new Date(Date.now() + 8 * HOUR).toISOString(),
        ...overrides
    };
}

const onHikeUpdated = vi.fn();

function response(data, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function renderComponent(value = hike()) {
    const view = render(<HikeCancellation hike={value} onHikeUpdated={onHikeUpdated} />);
    const dialog = view.container.querySelector("dialog");
    if (dialog) {
        dialog.showModal = vi.fn(function () { this.setAttribute("open", ""); });
        dialog.close = vi.fn(function () { this.removeAttribute("open"); });
    }
    return { ...view, dialog };
}

function openAndConfirm(dialog) {
    fireEvent.click(screen.getByRole("button", { name: "Cancel hike" }));
    return act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel hike" }));
    });
}

beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    onHikeUpdated.mockClear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("isHikeNotStarted", () => {
    it("is true only for ongoing hikes whose departure is in the future", () => {
        expect(isHikeNotStarted(hike())).toBe(true);
        expect(isHikeNotStarted(hike({ departureTime: new Date(Date.now() - HOUR).toISOString() }))).toBe(false);
        expect(isHikeNotStarted(hike({ status: "RETURNED" }))).toBe(false);
        expect(isHikeNotStarted(hike({ status: "CANCELLED" }))).toBe(false);
        expect(isHikeNotStarted(hike({ departureTime: "invalid-date" }))).toBe(false);
    });
});

describe("HikeCancellation", () => {
    it("renders nothing for a hike that has already started", () => {
        const { container } = renderComponent(hike({ departureTime: new Date(Date.now() - HOUR).toISOString() }));
        expect(container).toBeEmptyDOMElement();
    });

    it("renders nothing for a hike that is already closed", () => {
        const { container } = renderComponent(hike({ status: "CANCELLED" }));
        expect(container).toBeEmptyDOMElement();
    });

    it("asks for confirmation showing destination and departure", () => {
        const { dialog } = renderComponent();

        fireEvent.click(screen.getByRole("button", { name: "Cancel hike" }));

        expect(dialog.showModal).toHaveBeenCalledTimes(1);
        expect(dialog).toHaveTextContent("Cancel this hike?");
        expect(dialog).toHaveTextContent("Rifugio Quintino Sella");
        expect(dialog).toHaveTextContent("Departure");
        expect(fetch).not.toHaveBeenCalled();
    });

    it("keeps the hike when the hiker changes their mind", () => {
        const { dialog } = renderComponent();

        fireEvent.click(screen.getByRole("button", { name: "Cancel hike" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "Keep hike" }));

        expect(dialog.close).toHaveBeenCalledTimes(1);
        expect(fetch).not.toHaveBeenCalled();
        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    it("cancels the hike and reports the updated hike", async () => {
        const cancelled = hike({ status: "CANCELLED" });
        fetch.mockResolvedValueOnce(response(cancelled));
        const { dialog } = renderComponent();

        await openAndConfirm(dialog);

        expect(fetch).toHaveBeenCalledWith(
            "/api/hikes/1/cancel",
            expect.objectContaining({ method: "PATCH", credentials: "include" })
        );
        expect(dialog.close).toHaveBeenCalled();
        expect(onHikeUpdated).toHaveBeenCalledWith(cancelled);
    });

    it("shows the server error, e.g. when the hike has just started", async () => {
        fetch.mockResolvedValueOnce(response(
            { error: "Hike has already started: confirm your safe arrival instead" },
            409
        ));
        const { dialog } = renderComponent();

        await openAndConfirm(dialog);

        expect(within(dialog).getByRole("alert"))
            .toHaveTextContent("Hike has already started: confirm your safe arrival instead");
        expect(onHikeUpdated).not.toHaveBeenCalled();
        expect(dialog).toHaveAttribute("open");
    });

    it("rejects a response that does not confirm the cancellation", async () => {
        fetch.mockResolvedValueOnce(response(hike()));
        const { dialog } = renderComponent();

        await openAndConfirm(dialog);

        expect(within(dialog).getByRole("alert"))
            .toHaveTextContent("Could not verify the updated hike status. Please refresh the page.");
        expect(onHikeUpdated).not.toHaveBeenCalled();
    });

    it("shows a fallback error when the request has no message", async () => {
        fetch.mockRejectedValueOnce(new Error(""));
        const { dialog } = renderComponent();

        await openAndConfirm(dialog);

        expect(within(dialog).getByRole("alert")).toHaveTextContent("Unable to cancel the hike.");
    });

    it("prevents native dialog dismissal while cancelling (MH-210)", async () => {
        let resolveRequest;
        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));
        const { dialog } = renderComponent();

        fireEvent.click(screen.getByRole("button", { name: "Cancel hike" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel hike" }));

        const cancelEvent = new Event("cancel", { bubbles: true, cancelable: true });
        fireEvent(dialog, cancelEvent);

        expect(cancelEvent.defaultPrevented).toBe(true);

        await act(async () => {
            resolveRequest(response(hike({ status: "CANCELLED" })));
        });
    });
});
