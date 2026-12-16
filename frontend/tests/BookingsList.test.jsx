import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BookingsList from "../src/components/BookingsList.jsx";
import { api } from "../src/api/client.js";

vi.mock("../src/api/client.js", () => ({
  api: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}));

const booking = {
  id: 12,
  slotId: 10,
  numberOfPeople: 2,
  status: "CONFIRMED",
  allergyFlag: true,
  allergyDescription: "Peanuts",
  dietaryRequirements: [
    { description: "Vegetarian", allergies: false },
  ],
  tables: [],
  slot: {
    id: 10,
    date: "2099-11-23",
    startTime: "12:00:00",
    meal: "LUNCH",
  },
};

describe("BookingsList booking edit modal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows party requirements with allergy and diet badges from the array", () => {
    render(
      <BookingsList
        bookings={[
          {
            ...booking,
            allergyDescription: "Legacy allergy value",
            dietaryRequirements: [
              { description: "Peanuts", allergies: true },
              { description: "Vegetarian", allergies: false },
            ],
          },
        ]}
        onBookingUpdated={vi.fn()}
      />,
    );

    expect(screen.getByText("Party requirements")).toBeInTheDocument();
    expect(screen.getByText("Allergy")).toBeInTheDocument();
    expect(screen.getByText("Diet")).toBeInTheDocument();
    expect(screen.getByText("Peanuts")).toBeInTheDocument();
    expect(screen.getByText("Vegetarian")).toBeInTheDocument();
    expect(screen.queryByText("Legacy allergy value")).not.toBeInTheDocument();
  });

  it("shows the staff-updated badge when the booking was modified by staff (MH-198/MH-200)", () => {
    render(
      <BookingsList
        bookings={[{ ...booking, modifiedByStaffAt: "2099-11-20T10:00:00.000Z" }]}
        onBookingUpdated={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Updated by the hut on .*2099/),
    ).toBeInTheDocument();
  });

  it("hides the staff-updated badge when the booking was not modified by staff", () => {
    render(
      <BookingsList
        bookings={[{ ...booking, modifiedByStaffAt: null }]}
        onBookingUpdated={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Updated by the hut/)).not.toBeInTheDocument();
  });

  it("opens as a two-step modal and makes no requests for an unchanged booking", async () => {
    render(<BookingsList bookings={[booking]} onBookingUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Modify booking" }));

    expect(screen.getByLabelText("Date")).toHaveValue("2099-11-23");
    expect(screen.getByLabelText("Start time")).toHaveValue("12:00");
    expect(screen.getByLabelText("Number of guests")).toHaveValue(2);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(
      await screen.findByRole("button", {
        name: "Remove requirement: Vegetarian",
      }),
    ).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Modify booking" }),
      ).not.toBeInTheDocument();
    });
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("normalizes serialized date and time values before checking for changes", async () => {
    const serializedBooking = {
      ...booking,
      slot: {
        ...booking.slot,
        date: "2099-11-23T00:00:00.000Z",
        startTime: "12:00:00.000Z",
      },
    };
    render(
      <BookingsList bookings={[serializedBooking]} onBookingUpdated={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Modify booking" }));

    expect(screen.getByLabelText("Date")).toHaveValue("2099-11-23");
    expect(screen.getByLabelText("Start time")).toHaveValue("12:00");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(
      await screen.findByRole("button", {
        name: "Remove requirement: Vegetarian",
      }),
    ).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("does not mark an entered time as updated when it resolves to the same slot", async () => {
    api.get.mockResolvedValue({
      available: true,
      slotId: booking.slotId,
      date: booking.slot.date,
      startTime: booking.slot.startTime,
      partySize: booking.numberOfPeople,
      breakdown: "2 seats",
    });
    render(<BookingsList bookings={[booking]} onBookingUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Modify booking" }));
    fireEvent.change(screen.getByLabelText("Start time"), {
      target: { value: "13:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    const saveButton = await screen.findByRole("button", {
      name: "Save changes",
    });
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveTextContent("Updated");
    expect(dialog).not.toHaveTextContent("2 seats");
    expect(saveButton).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("checks changed availability and saves the returned slot in one patch", async () => {
    const onBookingUpdated = vi.fn();
    api.get.mockResolvedValue({
      available: true,
      slotId: 11,
      date: "2099-11-24",
      startTime: "12:00:00",
      meal: "LUNCH",
      partySize: 3,
      breakdown: "2 + 1 seats",
    });
    api.patch.mockResolvedValue({
      ...booking,
      slotId: 11,
      numberOfPeople: 3,
      dietaryRequirements: [
        { description: "Vegan", allergies: true },
      ],
      slot: {
        id: 11,
        date: "2099-11-24",
        startTime: "12:00:00",
        meal: "LUNCH",
      },
    });

    render(
      <BookingsList
        bookings={[booking]}
        onBookingUpdated={onBookingUpdated}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Modify booking" }));
    fireEvent.change(screen.getByLabelText("Date"), {
      target: { value: "2099-11-24" },
    });
    fireEvent.change(screen.getByLabelText("Number of guests"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText(/2 \+ 1 seats/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(
      "/availability?date=2099-11-24&startTime=12%3A00&partySize=3&skipBookingId=12",
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove requirement: Vegetarian",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add requirement" }));
    fireEvent.change(
      screen.getByLabelText("Requirement description"),
      { target: { value: "Vegan" } },
    );
    fireEvent.click(screen.getByLabelText("This is an allergy"));
    fireEvent.click(screen.getByRole("button", { name: "Add requirement" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith("/bookings/12", {
      slotId: 11,
      numberOfPeople: 3,
      dietaryRequirements: [{ description: "Vegan", allergies: true }],
    });
    expect(onBookingUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        slotId: 11,
        numberOfPeople: 3,
        slot: expect.objectContaining({ id: 11 }),
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("cancels an active booking after confirmation", async () => {
    const onBookingUpdated = vi.fn();
    const cancelledBooking = { ...booking, status: "CANCELLED" };
    api.patch.mockResolvedValue(cancelledBooking);

    const { rerender } = render(
      <BookingsList
        bookings={[booking]}
        hikerId={7}
        onBookingUpdated={onBookingUpdated}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    const dialog = screen.getByRole("dialog", { name: "Cancel booking?" });
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm cancellation" }),
    );

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/hikers/7/bookings/12/cancel"),
    );
    expect(onBookingUpdated).toHaveBeenCalledWith(cancelledBooking);
    rerender(
      <BookingsList
        bookings={[cancelledBooking]}
        hikerId={7}
        onBookingUpdated={onBookingUpdated}
      />,
    );
    expect(screen.getByText("CANCELLED")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Modify booking" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel booking" }),
    ).not.toBeInTheDocument();
  });

  it("shows cancellation errors and lets the user retry", async () => {
    api.patch.mockRejectedValueOnce(new Error("Booking is not active"));

    render(
      <BookingsList
        bookings={[booking]}
        hikerId={7}
        onBookingUpdated={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    const dialog = screen.getByRole("dialog", { name: "Cancel booking?" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm cancellation" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Booking is not active",
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Cancel booking" }),
      ).toBeEnabled(),
    );
  });

  // EMPTY STATE
  it("displays an empty state when no bookings exist", () => {
      render(
          <BookingsList
              bookings={[]}
              onBookingUpdated={vi.fn()}
          />
      );

      expect(screen.getByText("You have no upcoming bookings."))
          .toBeInTheDocument();
  });

  // TABLE ALLOCATION
  it.each([
      {
          tables: [{ tableNumber: 3 }],
          expected: "Table 3"
      },
      {
          tables: [
              { tableNumber: 3, allocatedSeats: 2 },
              { tableNumber: 4, seats: 4 }
          ],
          expected: "Table 3 (2 seats), Table 4 (4 seats)"
      }
  ])("displays allocated tables ($expected)", ({ tables, expected }) => {
      render(
          <BookingsList
              bookings={[{ ...booking, tables }]}
              onBookingUpdated={vi.fn()}
          />
      );

      expect(screen.getByText(expected))
          .toBeInTheDocument();
  });

  // MISSING SLOT INFORMATION
  it("handles missing slot information", () => {
      render(
          <BookingsList
              bookings={[{ ...booking, slot: null }]}
              onBookingUpdated={vi.fn()}
          />
      );

      expect(screen.getByText("Mountain hut booking"))
          .toBeInTheDocument();

      expect(screen.getByText(
          "Date unavailable from Time unavailable"
      )).toBeInTheDocument();

      expect(screen.queryByRole("button", {
          name: "Modify booking"
      })).not.toBeInTheDocument();

      expect(screen.getByRole("button", {
          name: "Cancel booking"
      })).toBeEnabled();
  });

  // MODIFICATION DEADLINE
  it("prevents modifications within the 48-hour deadline", () => {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const date = [
          tomorrow.getFullYear(),
          String(tomorrow.getMonth() + 1).padStart(2, "0"),
          String(tomorrow.getDate()).padStart(2, "0")
      ].join("-");

      render(
          <BookingsList
              bookings={[{
                  ...booking,
                  slot: {
                      ...booking.slot,
                      date,
                      startTime: "00:00:00"
                  }
              }]}
              onBookingUpdated={vi.fn()}
          />
      );

      expect(screen.queryByRole("button", {
          name: "Modify booking"
      })).not.toBeInTheDocument();

      expect(screen.getByRole("button", {
          name: "Cancel booking"
      })).toBeEnabled();
  });

  // KEYBOARD INTERACTION
  it.each([
      ["Modify booking", "Modify booking"],
      ["Cancel booking", "Cancel booking?"]
  ])(
      "closes the %s dialog when Escape is pressed",
      (buttonName, dialogName) => {
          render(
              <BookingsList
                  bookings={[booking]}
                  hikerId={7}
                  onBookingUpdated={vi.fn()}
              />
          );

          fireEvent.click(screen.getByRole("button", {
              name: buttonName
          }));

          expect(screen.getByRole("dialog", {
              name: dialogName
          })).toBeInTheDocument();

          // Other keys must not close the dialog.
          fireEvent.keyDown(document, { key: "Enter" });

          expect(screen.getByRole("dialog", {
              name: dialogName
          })).toBeInTheDocument();

          fireEvent.keyDown(document, { key: "Escape" });

          expect(screen.queryByRole("dialog"))
              .not.toBeInTheDocument();

          expect(api.patch).not.toHaveBeenCalled();
      }
  );

  // AVAILABILITY ERRORS
  it.each([
      [
          {
              available: false,
              reason: "Hiker already has a booking"
          },
          "You already have a booking"
      ],
      [
          {
              available: false,
              error: "No available seats"
          },
          "No available seats"
      ],
      [
          { available: false },
          "This booking slot is unavailable"
      ]
  ])(
      "handles unavailable slots (%j)",
      async (response, expectedMessage) => {
          api.get.mockResolvedValueOnce(response);

          render(
              <BookingsList
                  bookings={[booking]}
                  onBookingUpdated={vi.fn()}
              />
          );

          fireEvent.click(screen.getByRole("button", {
              name: "Modify booking"
          }));

          fireEvent.change(screen.getByLabelText("Start time"), {
              target: { value: "19:00" }
          });

          fireEvent.click(screen.getByRole("button", {
              name: "Next"
          }));

          expect(await screen.findByRole("alert"))
              .toHaveTextContent(expectedMessage);

          expect(screen.getByRole("button", {
              name: "Next"
          })).toBeEnabled();

          expect(screen.queryByRole("button", {
              name: "Save changes"
          })).not.toBeInTheDocument();

          expect(api.patch).not.toHaveBeenCalled();
      }
  );

  it("handles failed availability requests", async () => {
      api.get.mockRejectedValueOnce(
          new Error("Availability service unavailable")
      );

      render(
          <BookingsList
              bookings={[booking]}
              onBookingUpdated={vi.fn()}
          />
      );

      fireEvent.click(screen.getByRole("button", {
          name: "Modify booking"
      }));

      fireEvent.change(screen.getByLabelText("Start time"), {
          target: { value: "19:00" }
      });

      fireEvent.click(screen.getByRole("button", {
          name: "Next"
      }));

      expect(await screen.findByRole("alert"))
          .toHaveTextContent("Availability service unavailable");

      expect(screen.getByRole("button", {
          name: "Next"
      })).toBeEnabled();

      expect(api.patch).not.toHaveBeenCalled();
  });

  // BACK NAVIGATION
  it("returns to the first step while preserving entered information", async () => {
      render(
          <BookingsList
              bookings={[booking]}
              onBookingUpdated={vi.fn()}
          />
      );

      fireEvent.click(screen.getByRole("button", {
          name: "Modify booking"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Next"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Back"
      }));

      expect(screen.getByLabelText("Date"))
          .toHaveValue("2099-11-23");

      expect(screen.getByLabelText("Start time"))
          .toHaveValue("12:00");

      expect(screen.getByLabelText("Number of guests"))
          .toHaveValue(2);

      expect(api.get).not.toHaveBeenCalled();
      expect(api.patch).not.toHaveBeenCalled();
  });

  // UPDATE ERRORS
  it("displays modification errors and allows retrying", async () => {
      const onBookingUpdated = vi.fn();

      api.patch.mockRejectedValueOnce(
          new Error("Cannot modify another hiker booking")
      );

      render(
          <BookingsList
              bookings={[booking]}
              onBookingUpdated={onBookingUpdated}
          />
      );

      fireEvent.click(screen.getByRole("button", {
          name: "Modify booking"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Next"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Remove requirement: Vegetarian"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Save changes"
      }));

      expect(await screen.findByRole("alert"))
          .toHaveTextContent("You cannot modify this booking");

      expect(screen.getByRole("button", {
          name: "Save changes"
      })).toBeEnabled();

      expect(onBookingUpdated).not.toHaveBeenCalled();

      // Retry without a slot in the backend response.
      api.patch.mockResolvedValueOnce({
          id: booking.id,
          dietaryRequirements: []
      });

      fireEvent.click(screen.getByRole("button", {
          name: "Save changes"
      }));

      await waitFor(() => {
          expect(onBookingUpdated).toHaveBeenCalledWith({
              ...booking,
              dietaryRequirements: []
          });
      });

      expect(screen.queryByRole("dialog"))
          .not.toBeInTheDocument();

      expect(api.patch).toHaveBeenCalledTimes(2);
  });

  // CANCELLATION ABORT
  it("keeps the booking when cancellation is dismissed", () => {
      render(
          <BookingsList
              bookings={[booking]}
              hikerId={7}
              onBookingUpdated={vi.fn()}
          />
      );

      fireEvent.click(screen.getByRole("button", {
          name: "Cancel booking"
      }));

      fireEvent.click(screen.getByRole("button", {
          name: "Keep booking"
      }));

      expect(screen.queryByRole("dialog"))
          .not.toBeInTheDocument();

      expect(screen.getByText("CONFIRMED"))
          .toBeInTheDocument();

      expect(api.patch).not.toHaveBeenCalled();
  });

  it("closes the edit modal without sending an unchanged booking", () => {
    const onBookingUpdated = vi.fn();

    render(
        <BookingsList
            bookings={[booking]}
            onBookingUpdated={onBookingUpdated}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Modify booking"
    }));

    fireEvent.click(screen.getByRole("button", {
        name: "Next"
    }));

    const saveButton = screen.getByRole("button", {
        name: "Save changes"
    });

    expect(saveButton).toBeDisabled();

    // Bypass the disabled button to verify defensive validation.
    fireEvent.submit(saveButton.closest("form"));

    expect(screen.queryByRole("dialog"))
        .not.toBeInTheDocument();

    expect(api.get).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
    expect(onBookingUpdated).not.toHaveBeenCalled();
  });

  it("prevents keyboard dismissal during availability checking and saving", async () => {
    const onBookingUpdated = vi.fn();

    let resolveAvailability;
    let resolveUpdate;

    api.get.mockImplementationOnce(() => new Promise(resolve => {
        resolveAvailability = resolve;
    }));

    render(
        <BookingsList
            bookings={[booking]}
            onBookingUpdated={onBookingUpdated}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Modify booking"
    }));

    fireEvent.change(screen.getByLabelText("Start time"), {
        target: { value: "19:00" }
    });

    fireEvent.click(screen.getByRole("button", {
        name: "Next"
    }));

    expect(screen.getByRole("button", {
        name: "Checking..."
    })).toBeDisabled();

    expect(screen.getByRole("button", {
        name: "Cancel"
    })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByRole("dialog"))
        .toBeInTheDocument();

    const availability = {
        available: true,
        slotId: 11,
        date: booking.slot.date,
        startTime: "19:00:00",
        meal: "DINNER"
    };

    resolveAvailability(availability);

    const saveButton = await screen.findByRole("button", {
        name: "Save changes"
    });

    expect(saveButton).toBeEnabled();

    api.patch.mockImplementationOnce(() => new Promise(resolve => {
        resolveUpdate = resolve;
    }));

    fireEvent.click(saveButton);

    expect(screen.getByRole("button", {
        name: "Saving..."
    })).toBeDisabled();

    expect(screen.getByRole("button", {
        name: "Back"
    })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByRole("dialog"))
        .toBeInTheDocument();

    // The response omits the slot object.
    resolveUpdate({
        id: booking.id,
        slotId: 11
    });

    await waitFor(() => {
        expect(onBookingUpdated).toHaveBeenCalledWith({
            ...booking,
            slotId: 11,
            slot: {
                id: 11,
                date: booking.slot.date,
                startTime: "19:00:00",
                meal: "DINNER"
            }
        });
    });

    expect(screen.queryByRole("dialog"))
        .not.toBeInTheDocument();
  });

  it("prevents dismissing the cancellation modal during the request", async () => {
    const onBookingUpdated = vi.fn();

    let resolveCancellation;

    api.patch.mockImplementationOnce(() => new Promise(resolve => {
        resolveCancellation = resolve;
    }));

    render(
        <BookingsList
            bookings={[booking]}
            hikerId={7}
            onBookingUpdated={onBookingUpdated}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Cancel booking"
    }));

    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", {
        name: "Confirm cancellation"
    }));

    expect(within(dialog).getByRole("button", {
        name: "Cancelling..."
    })).toBeDisabled();

    expect(within(dialog).getByRole("button", {
        name: "Keep booking"
    })).toBeDisabled();

    expect(within(dialog).getByRole("button", {
        name: "Close"
    })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(dialog).toBeInTheDocument();

    expect(api.patch).toHaveBeenCalledTimes(1);

    const cancelledBooking = {
        ...booking,
        status: "CANCELLED"
    };

    resolveCancellation(cancelledBooking);

    await waitFor(() => {
        expect(onBookingUpdated)
            .toHaveBeenCalledExactlyOnceWith(cancelledBooking);
    });

    expect(screen.queryByRole("dialog"))
        .not.toBeInTheDocument();
  });

  it("discards an unfinished dietary requirement", () => {
    render(
        <BookingsList
            bookings={[booking]}
            onBookingUpdated={vi.fn()}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Modify booking"
    }));

    fireEvent.click(screen.getByRole("button", {
        name: "Next"
    }));

    fireEvent.click(screen.getByRole("button", {
        name: "Add requirement"
    }));

    const description = screen.getByLabelText(
        "Requirement description"
    );

    expect(screen.getByRole("button", {
        name: "Add requirement"
    })).toBeDisabled();

    fireEvent.change(description, {
        target: { value: "   " }
    });

    expect(screen.getByRole("button", {
        name: "Add requirement"
    })).toBeDisabled();

    fireEvent.change(description, {
        target: { value: "Peanut allergy" }
    });

    fireEvent.click(screen.getByLabelText("This is an allergy"));

    expect(screen.getByRole("button", {
        name: "Save changes"
    })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", {
        name: "Cancel"
    }));

    expect(screen.queryByLabelText("Requirement description"))
        .not.toBeInTheDocument();

    expect(screen.getByRole("button", {
        name: "Remove requirement: Vegetarian"
    })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {
        name: "Add requirement"
    }));

    expect(screen.getByLabelText("Requirement description"))
        .toHaveValue("");

    expect(screen.getByLabelText("This is an allergy"))
        .not.toBeChecked();

    expect(api.patch).not.toHaveBeenCalled();
  });

  it("displays a fallback error when availability checking fails", async () => {
    api.get.mockRejectedValueOnce({});

    render(
        <BookingsList
            bookings={[booking]}
            onBookingUpdated={vi.fn()}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Modify booking"
    }));

    fireEvent.change(screen.getByLabelText("Start time"), {
        target: { value: "19:00" }
    });

    fireEvent.click(screen.getByRole("button", {
        name: "Next"
    }));

    expect(await screen.findByRole("alert"))
        .toHaveTextContent("Unable to update the booking");

    expect(api.patch).not.toHaveBeenCalled();
});

it("displays a fallback error when cancellation fails", async () => {
    api.patch.mockRejectedValueOnce({});

    render(
        <BookingsList
            bookings={[booking]}
            hikerId={7}
            onBookingUpdated={vi.fn()}
        />
    );

    fireEvent.click(screen.getByRole("button", {
        name: "Cancel booking"
    }));

    fireEvent.click(screen.getByRole("button", {
        name: "Confirm cancellation"
    }));

    expect(await screen.findByRole("alert"))
        .toHaveTextContent("Unable to cancel the booking");

    expect(screen.getByRole("button", {
        name: "Confirm cancellation"
    })).toBeEnabled();
  });

  it("redirects to change password when the backend requires it (MH-210)", async () => {
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign },
    });
    const error = Object.assign(new Error("You must change your password"), {
      code: "PASSWORD_CHANGE_REQUIRED",
    });
    api.patch.mockRejectedValueOnce(error);

    render(
        <BookingsList
            bookings={[booking]}
            onBookingUpdated={vi.fn()}
        />
    );

    fireEvent.click(screen.getByRole("button", { name: "Modify booking" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", {
        name: "Remove requirement: Vegetarian"
    }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/change-password"));

    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it.each(["", "invalid", "99:00:00"])(
    "prevents modifying bookings with invalid start times (%s)",
    (startTime) => {
        render(
            <BookingsList
                bookings={[{
                    ...booking,
                    slot: {
                        ...booking.slot,
                        startTime
                    }
                }]}
                onBookingUpdated={vi.fn()}
            />
        );

        expect(screen.queryByRole("button", {
            name: "Modify booking"
        })).not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Cancel booking"
        })).toBeEnabled();

        expect(api.get).not.toHaveBeenCalled();
        expect(api.patch).not.toHaveBeenCalled();
    }
  );
});
