// MH-186: unit tests for StaffBookingEditModal in isolation (validation
// and requirement-editing edge cases not already covered indirectly
// through BookingsManager.test.jsx).
import { beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import StaffBookingEditModal from "../src/pages/staff/StaffBookingEditModal.jsx";
import { jsonResponse } from "./helpers/fetchMocks.js";

function mockSuccessfulPatch(response = { id: 30 }) {
  fetch.mockImplementation((url, options = {}) => {
    if (url === "/api/bookings/30/staff" && options.method === "PATCH") {
      return jsonResponse(200, response);
    }
    return jsonResponse(404, { error: "Not found" });
  });
}

function booking(overrides = {}) {
  return {
    id: 30,
    numberOfPeople: 3,
    dietaryRequirements: [{ allergies: true, description: "Peanuts" }],
    hiker: { firstName: "Ada", lastName: "Lovelace" },
    ...overrides,
  };
}

const slot = { totalCapacity: 8 };

function renderModal(props = {}) {
  const onClose = vi.fn();
  const onBookingUpdated = vi.fn();
  render(
    <StaffBookingEditModal
      booking={booking()}
      slot={slot}
      onClose={onClose}
      onBookingUpdated={onBookingUpdated}
      {...props}
    />,
  );
  return { onClose, onBookingUpdated };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => jsonResponse(404, { error: "Not found" })));
});

describe("StaffBookingEditModal", () => {
  test("rejects an invalid party size without calling the API", async () => {
    renderModal();

    fireEvent.change(screen.getByLabelText("Number of people"), {
      target: { value: "0" },
    });
    // Submitted directly: a native min="1" constraint would otherwise
    // block the click-triggered submission before the app's own check runs.
    fireEvent.submit(document.querySelector("form"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a valid number of people.",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  test("closes without calling the API when nothing changed", () => {
    const { onClose } = renderModal();

    const form = document.querySelector("form");
    fireEvent.submit(form);

    expect(onClose).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  test("shows an error and keeps the modal open when the update request fails", async () => {
    fetch.mockImplementation(() => jsonResponse(500, { error: "Unable to modify booking" }));
    const { onClose } = renderModal();

    fireEvent.change(screen.getByLabelText("Number of people"), {
      target: { value: "4" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Unable to modify booking")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("edits an existing requirement and submits the updated list", async () => {
    mockSuccessfulPatch();
    const { onBookingUpdated } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Edit requirement: Peanuts" }));
    expect(screen.getByLabelText("Requirement description")).toHaveValue("Peanuts");
    expect(screen.getByLabelText("This is an allergy")).toBeChecked();

    fireEvent.change(screen.getByLabelText("Requirement description"), {
      target: { value: "Vegetarian" },
    });
    fireEvent.click(screen.getByLabelText("This is an allergy"));
    fireEvent.click(screen.getByRole("button", { name: "Save requirement" }));

    expect(screen.queryByText("Peanuts")).not.toBeInTheDocument();
    expect(screen.getByText("Vegetarian")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onBookingUpdated).toHaveBeenCalledWith({ id: 30 }));
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/30/staff",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          numberOfPeople: 3,
          dietaryRequirements: [{ description: "Vegetarian", allergies: false }],
        }),
      }),
    );
  });

  test("removes an existing requirement and submits an empty list", async () => {
    mockSuccessfulPatch();
    const { onBookingUpdated } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Remove requirement: Peanuts" }));
    expect(screen.getByText("No dietary requirements have been added.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onBookingUpdated).toHaveBeenCalledWith({ id: 30 }));
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/30/staff",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ numberOfPeople: 3, dietaryRequirements: [] }),
      }),
    );
  });

  test("disables Save changes while the requirement form is open", () => {
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Add requirement" }));

    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  test("closes on Escape, but not while the requirement form is open", () => {
    const { onClose } = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "Add requirement" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    const requirementForm = document.querySelector(
      ".staff-booking-edit-requirement-form",
    );
    fireEvent.click(within(requirementForm).getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  test("closes on a backdrop click (MH-210)", () => {
    const { onClose } = renderModal();

    fireEvent.mouseDown(screen.getByRole("dialog"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
