// MH-155/MH-210: StaffBookingCancelModal was only exercised indirectly
// through BookingsManager's happy path; this covers it directly, including
// the Escape/backdrop-dismissal and error-handling behavior that was never
// reached that way.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import StaffBookingCancelModal from "../src/pages/staff/StaffBookingCancelModal.jsx";
import { jsonResponse } from "./helpers/fetchMocks.js";

const booking = {
  id: 42,
  hiker: { firstName: "Ada", lastName: "Lovelace" },
};

function renderModal(props = {}) {
  const onClose = vi.fn();
  const onBookingCancelled = vi.fn();
  render(
    <StaffBookingCancelModal
      booking={booking}
      onClose={onClose}
      onBookingCancelled={onBookingCancelled}
      {...props}
    />,
  );
  return { onClose, onBookingCancelled };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("StaffBookingCancelModal", () => {
  it("asks for confirmation naming the hiker", () => {
    renderModal();

    const dialog = screen.getByRole("dialog", { name: "Cancel booking?" });
    expect(dialog).toHaveTextContent("Ada Lovelace");
  });

  it("closes on Escape when idle", () => {
    const { onClose } = renderModal();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a backdrop click when idle", () => {
    const { onClose } = renderModal();

    fireEvent.mouseDown(screen.getByRole("dialog"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("cancels the booking and notifies the parent", async () => {
    const cancelled = { ...booking, status: "CANCELLED" };
    fetch.mockResolvedValueOnce(jsonResponse(200, cancelled));
    const { onClose, onBookingCancelled } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByRole("button", { name: "Cancelling..." })).toBeDisabled();
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/42/cancel",
      expect.objectContaining({ method: "PATCH" }),
    );

    await vi.waitFor(() => {
      expect(onBookingCancelled).toHaveBeenCalledWith(cancelled);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape and a backdrop click while cancelling", async () => {
    let resolveRequest;
    fetch.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRequest = resolve; }),
    );
    const { onClose } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    await screen.findByRole("button", { name: "Cancelling..." });

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(screen.getByRole("dialog"));

    expect(onClose).not.toHaveBeenCalled();

    resolveRequest(jsonResponse(200, { ...booking, status: "CANCELLED" }));
  });

  it("shows the error and keeps the modal open when cancellation fails", async () => {
    fetch.mockRejectedValueOnce(new Error("Booking is not active"));
    const { onClose, onBookingCancelled } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Booking is not active");
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onBookingCancelled).not.toHaveBeenCalled();
  });

  it("shows a fallback error when the failure has no message", async () => {
    fetch.mockRejectedValueOnce({});
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not cancel the booking.");
  });
});
