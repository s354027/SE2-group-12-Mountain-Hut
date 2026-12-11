import { beforeEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BookingsManager from "../src/pages/staff/BookingsManager.jsx";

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
  expect(screen.getByText("Allergies")).toBeInTheDocument();
  expect(screen.getByText("Peanuts")).toBeInTheDocument();
  expect(screen.getByText("Dietary requirements")).toBeInTheDocument();
  expect(screen.getByText("Vegetarian")).toBeInTheDocument();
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
