import { beforeEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BookingsManager from "../src/pages/staff/BookingsManager.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
  useAuth: () => ({ user: { role: "WARDEN" } }),
}));

function today() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

const slots = [
  { id: 10, date: today(), startTime: "12:00:00", duration: 90, meal: "LUNCH", status: "OPEN" },
  { id: 11, date: today(), startTime: "19:00:00", duration: 120, meal: "DINNER", status: "CLOSED" },
];

const bookings = [
  {
    id: 30,
    hiker: { firstName: "Ada", lastName: "Lovelace" },
    numberOfPeople: 3,
    tables: [{ tableNumber: 4, allocatedSeats: 2 }, { tableNumber: 5, allocatedSeats: 1 }],
    dietaryRequirements: [
      { allergies: true, description: "Peanuts" },
      { allergies: false, description: "Vegetarian" },
    ],
  },
];

const cancelledBookings = [
  {
    id: 30,
    hiker: { firstName: "Ada", lastName: "Lovelace" },
    numberOfPeople: 3,
    tables: [{ tableNumber: 4, allocatedSeats: 2 }, { tableNumber: 5, allocatedSeats: 1 }],
    dietaryRequirements: [
      { allergies: true, description: "Peanuts" },
      { allergies: false, description: "Vegetarian" },
    ],
    status: "CANCELLED",
  },
]

function renderBookingsManager() {
  return render(
    <MemoryRouter>
      <BookingsManager />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    return jsonResponse(404, { error: "Not found" });
  }));
});

test("defaults to today and the first open slot while keeping closed slots visible", async () => {
  renderBookingsManager();

  expect(screen.getByLabelText("Date")).toHaveValue(today());
  expect(screen.getByRole("link", { name: "Create booking" })).toHaveAttribute(
    "href",
    "/staff/bookings/new",
  );
  const slotSelect = await screen.findByLabelText("Slot");

  await waitFor(() => expect(slotSelect).toHaveValue("10"));
  expect(within(slotSelect).getByRole("option", { name: "12:00 – 13:30" })).toBeEnabled();
  expect(within(slotSelect).getByRole("option", { name: "19:00 – 21:00 (closed)" })).toBeDisabled();
  expect(within(slotSelect).getByRole("option", { name: "Select a slot" })).toBeDisabled();

  expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
  expect(screen.getByText("Contains allergies")).toBeInTheDocument();
  expect(screen.getByText("Table 4 (2 seats), Table 5 (1 seats)")).toBeInTheDocument();
  expect(screen.getByText("Party requirements")).toBeInTheDocument();
  expect(screen.getByText("Allergy")).toBeInTheDocument();
  expect(screen.getByText("Peanuts")).toBeInTheDocument();
  expect(screen.getByText("Diet")).toBeInTheDocument();
  expect(screen.getByText("Vegetarian")).toBeInTheDocument();
});

test("keeps modify actions visible but disabled after the slot has started", async () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const pastDate = [
    yesterday.getFullYear(),
    String(yesterday.getMonth() + 1).padStart(2, "0"),
    String(yesterday.getDate()).padStart(2, "0"),
  ].join("-");

  vi.stubGlobal(
    "fetch",
    vi.fn((url) => {
      if (url === `/api/slots?date=${today()}`) {
        return jsonResponse(200, [
          {
            id: 20,
            date: pastDate,
            startTime: "12:00:00",
            duration: 90,
            meal: "LUNCH",
            status: "OPEN",
          },
        ]);
      }
      if (url === `/api/bookings/staff?date=${today()}&slotId=20`) {
        return jsonResponse(200, bookings);
      }
      return jsonResponse(404, { error: "Not found" });
    }),
  );

  renderBookingsManager();

  const modifyButton = await screen.findByRole("button", {
    name: "Modify booking for Ada Lovelace",
  });
  const reassignButton = screen.getByRole("button", {
    name: "Reassign tables for Ada Lovelace",
  });

  expect(modifyButton).toBeDisabled();
  expect(reassignButton).toBeDisabled();
  expect(modifyButton).toHaveAttribute(
    "title",
    "This reservation can no longer be modified because the slot has started.",
  );
});

test("keep cancel action visible but disabled if slot already cancelled", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url) => {
      if (url === `/api/slots?date=${today()}`) {
        return jsonResponse(200, slots);
      }
      if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
        return jsonResponse(200, cancelledBookings);
      }
      return jsonResponse(404, { error: "Not found" });
    }),
  );

  renderBookingsManager();

  const cancelButton = await screen.findByRole("button", {
    name: "Cancel booking for Ada Lovelace",
  });

  expect(cancelButton).toBeDisabled();
  expect(cancelButton).toHaveAttribute(
    "title",
    "This reservation can no longer be cancelled because it has already been cancelled.",
  );
});

test("confirms staff booking cancellation and removes the booking", async () => {
  const cancelledBooking = { ...bookings[0], status: "CANCELLED" };
  fetch.mockImplementation((url, options = {}) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    if (url === "/api/bookings/30/cancel" && options.method === "PATCH") {
      return jsonResponse(200, cancelledBooking);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");
  fireEvent.click(
    screen.getByRole("button", { name: "Cancel booking for Ada Lovelace" }),
  );

  const dialog = screen.getByRole("dialog", { name: "Cancel booking?" });
  expect(within(dialog).getByRole("button", { name: "Keep Booking" })).toBeEnabled();
  expect(
    within(dialog).getByRole("button", { name: "Cancel booking" }),
  ).toBeEnabled();
  expect(
    within(dialog).getByText(/This action cannot be undone/),
  ).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith(
    "/api/bookings/30/cancel",
    expect.anything(),
  );

  fireEvent.click(
    within(dialog).getByRole("button", { name: "Cancel booking" }),
  );

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/30/cancel",
      expect.objectContaining({ method: "PATCH" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
  expect(
    screen.getByText("No active reservations for this slot."),
  ).toBeInTheDocument();
});

test("shows staff booking cancellation errors and lets the user retry", async () => {
  fetch.mockImplementation((url, options = {}) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    if (url === "/api/bookings/30/cancel" && options.method === "PATCH") {
      return jsonResponse(400, { error: "Booking is not active" });
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");
  fireEvent.click(
    screen.getByRole("button", { name: "Cancel booking for Ada Lovelace" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Cancel booking?" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Cancel booking" }),
  );

  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Booking is not active",
  );
  expect(
    within(dialog).getByRole("button", { name: "Cancel booking" }),
  ).toBeEnabled();
  expect(
    screen.getByRole("heading", { name: "Ada Lovelace" }),
  ).toBeInTheDocument();
});

test("edits party size and requirements while tables are reallocated automatically", async () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const futureDate = [
    tomorrow.getFullYear(),
    String(tomorrow.getMonth() + 1).padStart(2, "0"),
    String(tomorrow.getDate()).padStart(2, "0"),
  ].join("-");
  const futureSlot = {
    id: 12,
    date: futureDate,
    startTime: "12:00:00",
    duration: 90,
    meal: "LUNCH",
    status: "OPEN",
    totalCapacity: 8,
    tables: [
      { id: 101, tableNumber: 4, seats: 4 },
      { id: 102, tableNumber: 5, seats: 4 },
    ],
  };
  const futureBooking = {
    ...bookings[0],
    tables: [
      { id: 101, tableNumber: 4, seats: 4, allocatedSeats: 2 },
      { id: 102, tableNumber: 5, seats: 4, allocatedSeats: 1 },
    ],
  };

  fetch.mockImplementation((url, options = {}) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    if (url === `/api/slots?date=${futureDate}`) {
      return jsonResponse(200, [futureSlot]);
    }
    if (url === `/api/bookings/staff?date=${futureDate}&slotId=12`) {
      return jsonResponse(200, [futureBooking]);
    }
    if (url === "/api/bookings/30/staff" && options.method === "PATCH") {
      return jsonResponse(200, {
        ...futureBooking,
        numberOfPeople: 4,
        dietaryRequirements: [
          ...futureBooking.dietaryRequirements,
          { allergies: true, description: "Shellfish" },
        ],
        tables: [
          { id: 101, tableNumber: 4, seats: 4, allocatedSeats: 4 },
        ],
      });
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: futureDate },
  });
  await screen.findByText("Ada Lovelace");
  fireEvent.click(
    screen.getByRole("button", { name: "Modify booking for Ada Lovelace" }),
  );

  const dialog = screen.getByRole("dialog", { name: "Modify booking" });
  expect(within(dialog).getByLabelText("Number of people")).toHaveValue(3);

  fireEvent.change(within(dialog).getByLabelText("Number of people"), {
    target: { value: "4" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Add requirement" }));
  fireEvent.change(within(dialog).getByLabelText("Requirement description"), {
    target: { value: "Shellfish" },
  });
  fireEvent.click(within(dialog).getByLabelText("This is an allergy"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Add requirement" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      "/api/bookings/30/staff",
      expect.objectContaining({ method: "PATCH" }),
    );
    expect(fetch).not.toHaveBeenCalledWith(
      "/api/bookings/30/tables",
      expect.anything(),
    );
    expect(screen.queryByRole("dialog", { name: "Modify booking" })).toBeNull();
  });
  expect(screen.getByText("4 guests")).toBeInTheDocument();
  expect(screen.getByText("Table 4 (4 seats)")).toBeInTheDocument();
});

test("reassigns table seats without changing the party size", async () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const futureDate = [
    tomorrow.getFullYear(),
    String(tomorrow.getMonth() + 1).padStart(2, "0"),
    String(tomorrow.getDate()).padStart(2, "0"),
  ].join("-");
  const futureSlot = {
    id: 13,
    date: futureDate,
    startTime: "12:00:00",
    duration: 90,
    meal: "LUNCH",
    status: "OPEN",
    totalCapacity: 8,
    tables: [
      { id: 101, tableNumber: 4, seats: 4 },
      { id: 102, tableNumber: 5, seats: 4 },
      { id: 103, tableNumber: 6, seats: 2 },
    ],
  };
  const futureBooking = {
    ...bookings[0],
    tables: [
      { id: 101, tableNumber: 4, seats: 4, allocatedSeats: 2 },
      { id: 102, tableNumber: 5, seats: 4, allocatedSeats: 1 },
    ],
  };
  const reassignedBooking = {
    ...futureBooking,
    tables: [
      { id: 101, tableNumber: 4, seats: 4, allocatedSeats: 1 },
      { id: 102, tableNumber: 5, seats: 4, allocatedSeats: 2 },
    ],
  };

  fetch.mockImplementation((url, options = {}) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    if (url === `/api/slots?date=${futureDate}`) {
      return jsonResponse(200, [futureSlot]);
    }
    if (url === `/api/bookings/staff?date=${futureDate}&slotId=13`) {
      return jsonResponse(200, [futureBooking]);
    }
    if (url === `/api/slots/occupancy?from=${futureDate}&to=${futureDate}`) {
      return jsonResponse(200, [
        {
          id: 13,
          tables: [
            {
              id: 101,
              tableNumber: 4,
              totalSeats: 4,
              bookedSeats: 2,
              remainingSeats: 2,
            },
            {
              id: 102,
              tableNumber: 5,
              totalSeats: 4,
              bookedSeats: 1,
              remainingSeats: 3,
            },
            {
              id: 103,
              tableNumber: 6,
              totalSeats: 2,
              bookedSeats: 2,
              remainingSeats: 0,
            },
          ],
        },
      ]);
    }
    if (url === "/api/bookings/30/tables" && options.method === "PUT") {
      return jsonResponse(200, reassignedBooking);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: futureDate },
  });
  await screen.findByText("Ada Lovelace");
  fireEvent.click(
    screen.getByRole("button", {
      name: "Reassign tables for Ada Lovelace",
    }),
  );

  const dialog = screen.getByRole("dialog", { name: "Reassign tables" });
  expect(within(dialog).getByText(/3 guests/)).toBeInTheDocument();
  expect(await within(dialog).findByText("2 seats available")).toBeInTheDocument();
  expect(within(dialog).getByText("3 seats available")).toBeInTheDocument();
  expect(within(dialog).getByText("0 seats available")).toBeInTheDocument();
  expect(
    within(dialog).getByLabelText("Seats assigned to table 4"),
  ).toHaveAttribute("max", "4");
  expect(
    await within(dialog).findByLabelText("Seats assigned to table 6"),
  ).toBeDisabled();
  expect(
    await within(dialog).findByLabelText("Seats assigned to table 4"),
  ).toHaveValue(2);
  expect(fetch).toHaveBeenCalledWith(
    `/api/slots/occupancy?from=${futureDate}&to=${futureDate}`,
    expect.objectContaining({ method: "GET" }),
  );
  fireEvent.change(
    within(dialog).getByLabelText("Seats assigned to table 4"),
    { target: { value: "1" } },
  );
  fireEvent.change(
    within(dialog).getByLabelText("Seats assigned to table 5"),
    { target: { value: "2" } },
  );
  expect(within(dialog).getByText("3 seats available")).toBeInTheDocument();
  expect(within(dialog).getByText("2 seats available")).toBeInTheDocument();
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Save table assignment" }),
  );

  await waitFor(() => {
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
    expect(screen.queryByRole("dialog", { name: "Reassign tables" })).toBeNull();
  });
  expect(screen.getByText("3 guests")).toBeInTheDocument();
  expect(screen.getByText("Table 4 (1 seats), Table 5 (2 seats)")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith(
    "/api/bookings/30/staff",
    expect.anything(),
  );
});

test("reloads slots and reservations when the date changes", async () => {
  const nextDate = "2030-01-15";
  const nextSlots = [
    {
      id: 20,
      date: nextDate,
      startTime: "18:30:00",
      duration: 120,
      meal: "DINNER",
      status: "OPEN",
    },
  ];

  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, bookings);
    }
    if (url === `/api/slots?date=${nextDate}`) {
      return jsonResponse(200, nextSlots);
    }
    if (url === `/api/bookings/staff?date=${nextDate}&slotId=20`) {
      return jsonResponse(200, []);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");

  fireEvent.change(screen.getByLabelText("Date"), { target: { value: nextDate } });

  await waitFor(() => expect(screen.getByLabelText("Slot")).toHaveValue("20"));
  expect(await screen.findByText("No active reservations for this slot.")).toBeInTheDocument();
});

test("shows an empty state when there are no open slots", async () => {
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, [{ ...slots[1] }]);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByText("No open slots are available for this date.")).toBeInTheDocument();
  expect(screen.getByLabelText("Slot")).toBeEnabled();
  expect(within(screen.getByLabelText("Slot")).getByRole("option", {
    name: "19:00 – 21:00 (closed)",
  })).toBeDisabled();
});

test("renders incomplete booking data with fallback labels", async () => {
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, [
        { id: 10, date: today(), startTime: "12:00:00", status: "OPEN" },
      ]);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, [
        {
          id: 30,
          hikerName: "Fallback Hiker",
          numberOfPeople: 1,
          tables: [{ tableNumber: 2, seats: 4 }],
          dietaryRequirements: null,
        },
      ]);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByText("Fallback Hiker")).toBeInTheDocument();
  expect(screen.getByText("Table 2 (4 seats)")).toBeInTheDocument();
  expect(screen.getAllByText("12:00").length).toBeGreaterThan(0);
  expect(screen.getByText("Meal")).toBeInTheDocument();

  fireEvent.submit(screen.getByLabelText("Date").closest("form"));
});

test("shows slot load errors, including the fallback message", async () => {
  fetch.mockImplementation(() =>
    Promise.reject({}),
  );

  renderBookingsManager();

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load slots.");
});

test("shows malformed slot responses as a loading error", async () => {
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, {});
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Unexpected response while loading slots.",
  );
});

test("shows booking load errors, including the fallback message", async () => {
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return Promise.reject({});
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load reservations.",
  );
});

test("shows malformed booking responses as a loading error", async () => {
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, slots);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, {});
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Unexpected response while loading bookings.",
  );
});

test("paginates reservations and resets to the first page when the slot changes", async () => {
  const paginatedBookings = [
    ...bookings,
    {
      id: 31,
      hiker: { firstName: "Grace", lastName: "Hopper" },
      numberOfPeople: 2,
      tables: [{ tableNumber: 6, allocatedSeats: 2 }],
      dietaryRequirements: [],
    },
    {
      id: 32,
      hiker: { firstName: "Katherine", lastName: "Johnson" },
      numberOfPeople: 1,
      tables: [{ tableNumber: 7, allocatedSeats: 1 }],
      dietaryRequirements: [],
    },
    {
      id: 33,
      hiker: { firstName: "Dorothy", lastName: "Vaughan" },
      numberOfPeople: 2,
      tables: [{ tableNumber: 8, allocatedSeats: 2 }],
      dietaryRequirements: [],
    },
    {
      id: 34,
      hiker: { firstName: "Mary", lastName: "Jackson" },
      numberOfPeople: 3,
      tables: [{ tableNumber: 9, allocatedSeats: 3 }],
      dietaryRequirements: [],
    },
    {
      id: 35,
      hiker: { firstName: "Margaret", lastName: "Hamilton" },
      numberOfPeople: 2,
      tables: [{ tableNumber: 10, allocatedSeats: 2 }],
      dietaryRequirements: [],
    },
  ];

  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return jsonResponse(200, [
        slots[0],
        { ...slots[1], status: "OPEN", id: 12, startTime: "20:00:00" },
      ]);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) {
      return jsonResponse(200, paginatedBookings);
    }
    if (url === `/api/bookings/staff?date=${today()}&slotId=12`) {
      return jsonResponse(200, paginatedBookings);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();

  expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
  expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
  expect(screen.getByText("Katherine Johnson")).toBeInTheDocument();
  expect(screen.queryByText("Margaret Hamilton")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(await screen.findByText("Margaret Hamilton")).toBeInTheDocument();
  expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "1" }));
  expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Slot"), { target: { value: "12" } });

  await screen.findByText("Ada Lovelace");
  expect(screen.getByRole("button", { name: "1" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("navigation", { name: "Reservations pages" })).toBeInTheDocument();
});

test("shows an error when the occupancy response is malformed, and retries (MH-210)", async () => {
  // Use a slot dated tomorrow so it has not started yet, whatever the time of
  // day the test runs (a started slot disables the "Reassign tables" button).
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const futureDate = [
    tomorrow.getFullYear(),
    String(tomorrow.getMonth() + 1).padStart(2, "0"),
    String(tomorrow.getDate()).padStart(2, "0"),
  ].join("-");
  const futureSlots = [{ ...slots[0], date: futureDate }];

  let occupancyCalls = 0;
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) return jsonResponse(200, futureSlots);
    if (url === `/api/bookings/staff?date=${today()}&slotId=10`) return jsonResponse(200, bookings);
    if (url.startsWith("/api/slots/occupancy")) {
      occupancyCalls += 1;
      return jsonResponse(200, occupancyCalls === 1 ? { not: "an array" } : []);
    }
    return jsonResponse(404, { error: "Not found" });
  });

  renderBookingsManager();
  await screen.findByText("Ada Lovelace");
  fireEvent.click(screen.getByRole("button", { name: "Reassign tables for Ada Lovelace" }));

  const dialog = screen.getByRole("dialog", { name: "Reassign tables" });
  expect(await within(dialog).findByRole("alert"))
    .toHaveTextContent("Unexpected response while loading table occupancy.");

  fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));

  expect(await within(dialog).findByRole("alert"))
    .toHaveTextContent("Occupancy was not found for the selected slot.");
  expect(occupancyCalls).toBe(2);
});

test("stops loading slots after the component unmounts mid-request (MH-210)", async () => {
  let resolveSlots;
  fetch.mockImplementation((url) => {
    if (url === `/api/slots?date=${today()}`) {
      return new Promise((resolve) => { resolveSlots = resolve; });
    }
    return jsonResponse(404, { error: "Not found" });
  });

  const { unmount } = renderBookingsManager();
  unmount();

  resolveSlots(jsonResponse(200, slots));
  await Promise.resolve();
  await Promise.resolve();
});
