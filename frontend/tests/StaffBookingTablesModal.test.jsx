// MH-186: unit tests for StaffBookingTablesModal in isolation (allocation
// validity and occupancy edge cases not already covered indirectly
// through BookingsManager.test.jsx).
import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import StaffBookingTablesModal from "../src/pages/staff/StaffBookingTablesModal.jsx";
import { jsonResponse } from "./helpers/fetchMocks.js";

function saveButton() {
  return screen.getByRole("button", { name: "Save table assignment" });
}

function changeSeats(tableNumber, value) {
  fireEvent.change(screen.getByLabelText(`Seats assigned to table ${tableNumber}`), {
    target: { value },
  });
}

function booking(overrides = {}) {
  return {
    id: 30,
    numberOfPeople: 3,
    hiker: { firstName: "Ada", lastName: "Lovelace" },
    tables: [
      { id: 101, tableNumber: 4, allocatedSeats: 2 },
      { id: 102, tableNumber: 5, allocatedSeats: 1 },
    ],
    ...overrides,
  };
}

function occupancy(overrides = {}) {
  return {
    tables: [
      { id: 101, tableNumber: 4, totalSeats: 4, remainingSeats: 2 },
      { id: 102, tableNumber: 5, totalSeats: 4, remainingSeats: 3 },
    ],
    ...overrides,
  };
}

function renderModal(props = {}) {
  const onClose = vi.fn();
  const onBookingUpdated = vi.fn();
  const onRetryOccupancy = vi.fn();
  render(
    <StaffBookingTablesModal
      booking={booking()}
      occupancy={occupancy()}
      occupancyLoading={false}
      occupancyError=""
      onClose={onClose}
      onBookingUpdated={onBookingUpdated}
      onRetryOccupancy={onRetryOccupancy}
      {...props}
    />,
  );
  return { onClose, onBookingUpdated, onRetryOccupancy };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => jsonResponse(404, { error: "Not found" })));
});

describe("StaffBookingTablesModal", () => {
  test("disables saving while the allocated seats do not add up to the party size", () => {
    renderModal();

    changeSeats(4, "1");

    expect(screen.getByText("2 / 3 seats assigned")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  test("rejects a table allocation above its assignable capacity", () => {
    renderModal();

    // Table 4 has 2 seats currently assigned + 2 free = 4 assignable seats.
    changeSeats(4, "5");

    expect(saveButton()).toBeDisabled();
  });

  test("keeps saving disabled when nothing has changed", () => {
    renderModal();

    expect(saveButton()).toBeDisabled();
  });

  test("shows the occupancy loading state", () => {
    renderModal({ occupancy: null, occupancyLoading: true });

    expect(screen.getByText("Loading table occupancy...")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  test("shows the occupancy error and retries on request", () => {
    const { onRetryOccupancy } = renderModal({
      occupancy: null,
      occupancyError: "Could not load table occupancy.",
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load table occupancy.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetryOccupancy).toHaveBeenCalled();
  });

  test("shows a message when the slot has no tables", () => {
    renderModal({ occupancy: occupancy({ tables: [] }) });

    expect(
      screen.getByText("No tables are assigned to this slot."),
    ).toBeInTheDocument();
  });

  test("shows an error and keeps the modal open when the save request fails", async () => {
    fetch.mockImplementation(() =>
      jsonResponse(500, { error: "Could not reassign the tables." }),
    );
    const { onClose } = renderModal();

    changeSeats(4, "1");
    changeSeats(5, "2");
    fireEvent.click(saveButton());

    expect(
      await screen.findByText("Could not reassign the tables."),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("saves a valid reassignment", async () => {
    fetch.mockImplementation((url, options = {}) => {
      if (url === "/api/bookings/30/tables" && options.method === "PUT") {
        return jsonResponse(200, { id: 30 });
      }
      return jsonResponse(404, { error: "Not found" });
    });
    const { onBookingUpdated } = renderModal();

    changeSeats(4, "1");
    changeSeats(5, "2");
    fireEvent.click(saveButton());

    await waitFor(() => expect(onBookingUpdated).toHaveBeenCalledWith({ id: 30 }));
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/30/tables",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          tables: [
            { tableId: 101, allocatedSeats: 1 },
            { tableId: 102, allocatedSeats: 2 },
          ],
        }),
      }),
    );
  });

  test("closes on Escape when idle (MH-210)", () => {
    const { onClose } = renderModal();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("closes on a backdrop click when idle (MH-210)", () => {
    const { onClose } = renderModal();

    fireEvent.mouseDown(screen.getByRole("dialog"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("rejects a bypassed submit with an invalid allocation (MH-210)", () => {
    renderModal();
    changeSeats(4, "1");

    fireEvent.submit(saveButton().closest("form"));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Assigned seats must match the party size and table capacity.",
    );
  });

  test("closes without a request on a bypassed submit with no changes (MH-210)", () => {
    const { onClose } = renderModal();

    fireEvent.submit(saveButton().closest("form"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
});
