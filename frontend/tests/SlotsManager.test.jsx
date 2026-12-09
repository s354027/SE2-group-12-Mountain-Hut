import { render, screen, waitFor, within } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import SlotsManager from "../src/pages/staff/SlotsManager.jsx";

const TABLES = [
  { id: 1, tableNumber: 1, seats: 4 },
  { id: 2, tableNumber: 2, seats: 2 },
];

// Always within the calendar's default "current week" view, regardless of
// which day the suite happens to run on.
function todayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const SOURCE_SLOT = {
  id: 10,
  date: todayISO(),
  startTime: "12:00:00",
  duration: 60,
  meal: "LUNCH",
  totalCapacity: 4,
  status: "OPEN",
  tables: [TABLES[0]],
};

function jsonResponse(status, data) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  });
}

function stubFetch(extra = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url, options = {}) => {
      const method = options.method || "GET";

      if (url === "/api/slots" && method === "GET") {
        return jsonResponse(200, [SOURCE_SLOT]);
      }
      if (url === "/api/tables" && method === "GET") {
        return jsonResponse(200, TABLES);
      }
      if (extra[`${method} ${url}`]) {
        return extra[`${method} ${url}`](options);
      }
      if (url === "/api/slots" && method === "POST") {
        return jsonResponse(201, { id: 99, tables: [] });
      }

      throw new Error(`Unhandled request: ${method} ${url}`);
    }),
  );
}

beforeEach(() => {
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function waitForSlotsLoaded() {
  await screen.findByLabelText("Copy tables from previous slot");
}

async function copyFromSourceSlot() {
  fireEvent.change(screen.getByLabelText("Copy tables from previous slot"), {
    target: { value: String(SOURCE_SLOT.id) },
  });
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await screen.findByText("Tables copied from the selected slot.");
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2030-12-05" } });
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "19:00" } });
}

test("copying in Add mode prefills the selection locally, without calling the copy-tables endpoint", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await copyFromSourceSlot();

  const selected = screen.getByLabelText("Selected tables");
  expect(within(selected).getByText("Table 1")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith(
    expect.stringContaining("/copy-tables"),
    expect.anything(),
  );
});

test("submitting right after a copy sends the copied table list as an explicit snapshot", async () => {
  stubFetch({
    "POST /api/slots": () => jsonResponse(201, { id: 99, tables: [TABLES[0]] }),
  });
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await copyFromSourceSlot();
  fillRequiredFields();
  fireEvent.click(screen.getByRole("button", { name: "Add slot" }));

  await waitFor(() => {
    const call = fetch.mock.calls.find(([url, options]) => url === "/api/slots" && options.method === "POST");
    expect(call).toBeTruthy();
  });

  const [, options] = fetch.mock.calls.find(
    ([url, requestOptions]) => url === "/api/slots" && requestOptions.method === "POST",
  );
  const body = JSON.parse(options.body);
  expect(body).not.toHaveProperty("sourceSlotId");
  expect(body.tableIds).toEqual([TABLES[0].id]);
});

test("the copied table selection can still be edited before submitting", async () => {
  stubFetch({
    "POST /api/slots": () => jsonResponse(201, { id: 99, tables: [TABLES[0], TABLES[1]] }),
  });
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await copyFromSourceSlot();

  fireEvent.click(screen.getByRole("checkbox", { name: /Table 2/ }));

  fillRequiredFields();
  fireEvent.click(screen.getByRole("button", { name: "Add slot" }));

  await waitFor(() => {
    const call = fetch.mock.calls.find(([url, options]) => url === "/api/slots" && options.method === "POST");
    expect(call).toBeTruthy();
  });

  const [, options] = fetch.mock.calls.find(
    ([url, requestOptions]) => url === "/api/slots" && requestOptions.method === "POST",
  );
  const body = JSON.parse(options.body);
  expect(body.tableIds.slice().sort()).toEqual([1, 2]);
});

test("copying while editing an existing slot still goes through the copy-tables endpoint", async () => {
  const otherSlot = { ...SOURCE_SLOT, id: 11, startTime: "19:00:00", tables: [TABLES[1]] };
  vi.stubGlobal(
    "fetch",
    vi.fn((url, options = {}) => {
      const method = options.method || "GET";
      if (url === "/api/slots" && method === "GET") {
        return jsonResponse(200, [SOURCE_SLOT, otherSlot]);
      }
      if (url === "/api/tables" && method === "GET") {
        return jsonResponse(200, TABLES);
      }
      if (url === `/api/slots/${SOURCE_SLOT.id}/copy-tables` && method === "POST") {
        return jsonResponse(200, { ...SOURCE_SLOT, tables: [TABLES[1]] });
      }
      throw new Error(`Unhandled request: ${method} ${url}`);
    }),
  );

  render(<SlotsManager />);
  await waitForSlotsLoaded();

  const rows = await screen.findAllByRole("row");
  const sourceSlotRow = rows.find((row) => within(row).queryByText("12:00"));
  fireEvent.click(within(sourceSlotRow).getByRole("button", { name: "Edit" }));

  fireEvent.change(screen.getByLabelText("Copy tables from previous slot"), {
    target: { value: String(otherSlot.id) },
  });
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      `/api/slots/${SOURCE_SLOT.id}/copy-tables`,
      expect.objectContaining({ method: "POST" }),
    );
  });

  const [, options] = fetch.mock.calls.find(
    ([callUrl]) => callUrl === `/api/slots/${SOURCE_SLOT.id}/copy-tables`,
  );
  expect(JSON.parse(options.body)).toEqual({ sourceSlotId: otherSlot.id });
});

// Additional helpers for validation, calendar and CRUD tests.

function stubSlots({
  slots = [SOURCE_SLOT],
  tables = TABLES,
  handlers = {},
} = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url, options = {}) => {
      const method = options.method || "GET";
      const handler = handlers[`${method} ${url}`];

      if (handler) {
        return handler(options);
      }

      if (url === "/api/slots" && method === "GET") {
        return jsonResponse(200, slots);
      }

      if (url === "/api/tables" && method === "GET") {
        return jsonResponse(200, tables);
      }

      if (url === "/api/slots" && method === "POST") {
        return jsonResponse(201, { id: 99 });
      }

      throw new Error(`Unhandled request: ${method} ${url}`);
    }),
  );
}

function submitSlotForm() {
  fireEvent.submit(
    screen.getByLabelText("Date").closest("form"),
  );
}

async function editSourceSlot() {
  const startTime = SOURCE_SLOT.startTime.slice(0, 5);
  const cell = await screen.findByText(startTime);
  const row = cell.closest("tr");

  fireEvent.click(
    within(row).getByRole("button", { name: "Edit" }),
  );
}

function changeSlotField(label, value) {
  fireEvent.change(screen.getByLabelText(label), {
    target: { value },
  });
}

function expectNoWriteRequests() {
  const writes = fetch.mock.calls.filter(
    ([, options]) => options.method !== "GET",
  );

  expect(writes).toHaveLength(0);
}

function shiftedDate(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

// EMPTY STATES

test("displays the empty state when no slots or tables exist", async () => {
  stubSlots({
    slots: [],
    tables: [],
  });

  render(<SlotsManager />);

  expect(
    await screen.findByText("No slots yet. Add the first one below."),
  ).toBeInTheDocument();

  expect(
    screen.getByText(
      "No tables available. Add tables in the Tables manager first.",
    ),
  ).toBeInTheDocument();

  expect(
    screen.queryByLabelText("Copy tables from previous slot"),
  ).not.toBeInTheDocument();

  expect(screen.getByLabelText("Date")).toHaveValue("");
  expect(screen.getByLabelText("Start time")).toHaveValue("");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(60);
  expect(screen.getByLabelText("Meal")).toHaveValue("LUNCH");
  expect(screen.getByLabelText("Status")).toHaveValue("OPEN");
});

// FORM VALIDATION

test("rejects a slot without a date", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  submitSlotForm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Date is required.",
  );

  expectNoWriteRequests();
});

test("rejects a slot without a start time", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  changeSlotField("Date", todayISO());

  submitSlotForm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Start time is required.",
  );

  expectNoWriteRequests();
});

test("rejects an invalid meal value", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  fillRequiredFields();

  // Simulate an invalid value outside the available select options.
  changeSlotField("Meal", "BREAKFAST");

  submitSlotForm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Meal must be LUNCH or DINNER.",
  );

  expectNoWriteRequests();
});

test.each(["", "0", "-1", "1.5"])(
  "rejects an invalid duration (%s)",
  async (duration) => {
    render(<SlotsManager />);
    await waitForSlotsLoaded();

    fillRequiredFields();

    changeSlotField("Duration (minutes)", duration);

    submitSlotForm();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Duration must be a whole number of minutes (at least 1).",
    );

    expectNoWriteRequests();
  },
);

test("rejects a slot without selected tables", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  fillRequiredFields();
  submitSlotForm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Select at least one table.",
  );

  expectNoWriteRequests();
});

// TABLE SELECTION

test("updates total capacity when tables are selected and deselected", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  const table1 = screen.getByRole("checkbox", {
    name: /Table 1/,
  });

  const table2 = screen.getByRole("checkbox", {
    name: /Table 2/,
  });

  expect(table1).not.toBeChecked();
  expect(table2).not.toBeChecked();

  expect(screen.getByText("0 seats", { exact: true }))
    .toBeInTheDocument();

  fireEvent.click(table1);

  expect(table1).toBeChecked();
  expect(screen.getByText("1 table selected"))
    .toBeInTheDocument();

  expect(
    within(screen.getByLabelText("Selected tables"))
      .getByText("Table 1"),
  ).toBeInTheDocument();

  fireEvent.click(table2);

  expect(screen.getByText("2 tables selected"))
    .toBeInTheDocument();

  expect(screen.getByText("6 seats", { exact: true }))
    .toBeInTheDocument();

  fireEvent.click(table1);

  expect(table1).not.toBeChecked();
  expect(table2).toBeChecked();

  expect(
    within(screen.getByLabelText("Selected tables"))
      .queryByText("Table 1"),
  ).not.toBeInTheDocument();

  fireEvent.click(table2);

  expect(screen.queryByLabelText("Selected tables"))
    .not.toBeInTheDocument();

  expect(screen.getByText("Select tables"))
    .toBeInTheDocument();

  expect(screen.getByText("0 seats", { exact: true }))
    .toBeInTheDocument();

  expectNoWriteRequests();
});

// EDITING

test("prefills the slot form and allows cancelling changes", async () => {
  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await editSourceSlot();

  expect(screen.getByRole("heading", {
    name: "Edit the slot",
  })).toBeInTheDocument();

  expect(screen.getByLabelText("Date"))
    .toHaveValue(SOURCE_SLOT.date);

  expect(screen.getByLabelText("Start time"))
    .toHaveValue("12:00");

  expect(screen.getByLabelText("Duration (minutes)"))
    .toHaveValue(60);

  expect(screen.getByLabelText("Meal"))
    .toHaveValue("LUNCH");

  expect(screen.getByLabelText("Status"))
    .toHaveValue("OPEN");

  expect(screen.getByRole("checkbox", {
    name: /Table 1/,
  })).toBeChecked();

  // The slot being edited cannot be its own copy source.
  expect(
    screen.queryByLabelText("Copy tables from previous slot"),
  ).not.toBeInTheDocument();

  changeSlotField("Duration (minutes)", "120");
  changeSlotField("Meal", "DINNER");
  changeSlotField("Status", "CLOSED");

  fireEvent.click(screen.getByRole("button", {
    name: "Cancel",
  }));

  expect(screen.getByRole("heading", {
    name: "Add a slot",
  })).toBeInTheDocument();

  expect(screen.getByLabelText("Date")).toHaveValue("");
  expect(screen.getByLabelText("Start time")).toHaveValue("");
  expect(screen.getByLabelText("Duration (minutes)")).toHaveValue(60);
  expect(screen.getByLabelText("Meal")).toHaveValue("LUNCH");
  expect(screen.getByLabelText("Status")).toHaveValue("OPEN");

  expect(screen.queryByLabelText("Selected tables"))
    .not.toBeInTheDocument();

  expectNoWriteRequests();
});

test("updates an existing slot and reloads the calendar", async () => {
  let currentSlots = [SOURCE_SLOT];

  const updatedSlot = {
    ...SOURCE_SLOT,
    startTime: "19:00:00",
    duration: 90,
    meal: "DINNER",
    status: "CLOSED",
    tables: TABLES,
    totalCapacity: 6,
  };

  stubSlots({
    handlers: {
      "GET /api/slots": () => jsonResponse(200, currentSlots),

      [`PUT /api/slots/${SOURCE_SLOT.id}`]: () => {
        currentSlots = [updatedSlot];
        return jsonResponse(200, updatedSlot);
      },
    },
  });

  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await editSourceSlot();

  changeSlotField("Start time", "19:00");
  changeSlotField("Duration (minutes)", "90");
  changeSlotField("Meal", "DINNER");
  changeSlotField("Status", "CLOSED");

  fireEvent.click(screen.getByRole("checkbox", {
    name: /Table 2/,
  }));

  fireEvent.click(screen.getByRole("button", {
    name: "Save changes",
  }));

  expect(await screen.findByText("Slot updated."))
    .toBeInTheDocument();

  expect(fetch).toHaveBeenCalledWith(
    `/api/slots/${SOURCE_SLOT.id}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        date: SOURCE_SLOT.date,
        startTime: "19:00",
        duration: 90,
        meal: "DINNER",
        totalCapacity: 6,
        tableIds: [1, 2],
        status: "CLOSED",
      }),
    },
  );

  const cell = await screen.findByText("19:00");
  const row = within(cell.closest("tr"));

  expect(row.getByText("DINNER")).toBeInTheDocument();
  expect(row.getByText("CLOSED")).toBeInTheDocument();
  expect(row.getByText("1, 2")).toBeInTheDocument();

  expect(screen.queryByText("12:00", { exact: true }))
    .not.toBeInTheDocument();

  expect(screen.getByRole("heading", {
    name: "Add a slot",
  })).toBeInTheDocument();
});

// SAVING STATE

test("disables saving and cancellation during a pending update", async () => {
  let resolveUpdate;

  stubSlots({
    handlers: {
      [`PUT /api/slots/${SOURCE_SLOT.id}`]: () =>
        new Promise(resolve => {
          resolveUpdate = resolve;
        }),
    },
  });

  render(<SlotsManager />);
  await waitForSlotsLoaded();

  await editSourceSlot();

  changeSlotField("Duration (minutes)", "90");

  fireEvent.click(screen.getByRole("button", {
    name: "Save changes",
  }));

  expect(screen.getByRole("button", {
    name: "Saving...",
  })).toBeDisabled();

  expect(screen.getByRole("button", {
    name: "Cancel",
  })).toBeDisabled();

  resolveUpdate({
    ok: true,
    status: 200,
    json: async () => ({
      ...SOURCE_SLOT,
      duration: 90,
    }),
  });

  expect(await screen.findByText("Slot updated."))
    .toBeInTheDocument();

  await waitFor(() => {
    expect(screen.getByRole("button", {
      name: "Add slot",
    })).toBeEnabled();
  });
});

// SAVE ERRORS

test.each([
  {
    error: new Error("Overlapping slot"),
    expectedMessage: "Overlapping slot",
  },
  {
    error: {},
    expectedMessage: "Could not save the slot.",
  },
])(
  "handles slot creation errors ($expectedMessage)",
  async ({ error, expectedMessage }) => {
    stubSlots({
      handlers: {
        "POST /api/slots": () => Promise.reject(error),
      },
    });

    render(<SlotsManager />);
    await waitForSlotsLoaded();

    fillRequiredFields();

    fireEvent.click(screen.getByRole("checkbox", {
      name: /Table 1/,
    }));

    submitSlotForm();

    expect(await screen.findByRole("alert"))
      .toHaveTextContent(expectedMessage);

    expect(screen.getByRole("button", {
      name: "Add slot",
    })).toBeEnabled();

    // Failed submissions must preserve form data.
    expect(screen.getByLabelText("Date"))
      .toHaveValue("2030-12-05");

    expect(screen.getByLabelText("Start time"))
      .toHaveValue("19:00");

    expect(screen.getByRole("checkbox", {
      name: /Table 1/,
    })).toBeChecked();

    expect(screen.queryByText("Slot created."))
      .not.toBeInTheDocument();
  },
);

// LOADING ERRORS AND RETRY

test.each([
  {
    error: new Error("Service unavailable"),
    expectedMessage: "Service unavailable",
  },
  {
    error: {},
    expectedMessage: "Could not load the slots.",
  },
])(
  "handles slot loading errors and retries ($expectedMessage)",
  async ({ error, expectedMessage }) => {
    let shouldFail = true;

    stubSlots({
      handlers: {
        "GET /api/slots": () => {
          if (shouldFail) {
            shouldFail = false;
            return Promise.reject(error);
          }

          return jsonResponse(200, [SOURCE_SLOT]);
        },
      },
    });

    render(<SlotsManager />);

    expect(await screen.findByRole("alert"))
      .toHaveTextContent(expectedMessage);

    fireEvent.click(screen.getByRole("button", {
      name: "Retry",
    }));

    expect(await screen.findByText("12:00"))
      .toBeInTheDocument();

    expect(screen.queryByRole("alert"))
      .not.toBeInTheDocument();

    const slotRequests = fetch.mock.calls.filter(
      ([url]) => url === "/api/slots",
    );

    expect(slotRequests).toHaveLength(2);
  },
);

test.each([
  {
    error: new Error("Tables unavailable"),
    expectedMessage: "Tables unavailable",
  },
  {
    error: {},
    expectedMessage: "Could not load tables.",
  },
])(
  "handles table loading errors ($expectedMessage)",
  async ({ error, expectedMessage }) => {
    stubSlots({
      handlers: {
        "GET /api/tables": () => Promise.reject(error),
      },
    });

    render(<SlotsManager />);

    expect(await screen.findByRole("alert"))
      .toHaveTextContent(expectedMessage);

    expect(screen.queryByRole("checkbox"))
      .not.toBeInTheDocument();

    expect(screen.queryByText(
      "No tables available. Add tables in the Tables manager first.",
    )).not.toBeInTheDocument();
  },
);

// TABLE CHANGE EVENTS

test("reloads tables and slots when table configuration changes", async () => {
  let currentTables = TABLES;
  let currentSlots = [SOURCE_SLOT];

  stubSlots({
    handlers: {
      "GET /api/tables": () => jsonResponse(200, currentTables),
      "GET /api/slots": () => jsonResponse(200, currentSlots),
    },
  });

  const { unmount } = render(<SlotsManager />);

  await waitForSlotsLoaded();

  expect(screen.getByRole("checkbox", {
    name: /Table 1/,
  })).toBeInTheDocument();

  currentTables = [
    { id: 3, tableNumber: 3, seats: 8 },
  ];

  currentSlots = [];

  fireEvent(window, new Event("mountainhut:tables-changed"));

  expect(await screen.findByRole("checkbox", {
    name: /Table 3/,
  })).toBeInTheDocument();

  expect(await screen.findByText(
    "No slots yet. Add the first one below.",
  )).toBeInTheDocument();

  expect(screen.queryByRole("checkbox", {
    name: /Table 1/,
  })).not.toBeInTheDocument();

  expect(fetch).toHaveBeenCalledTimes(4);

  unmount();

  // The event listener must be removed after unmounting.
  fireEvent(window, new Event("mountainhut:tables-changed"));

  expect(fetch).toHaveBeenCalledTimes(4);
});

test("logs unexpected errors when refreshing slots and tables", async () => {
  render(<SlotsManager />);
  await screen.findByRole("checkbox", { name: /Table 1/ });

  const unexpectedError = new Error("Unexpected refresh failure");
  const promiseAllSpy = vi.spyOn(Promise, "all").mockRejectedValueOnce(unexpectedError);
  const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    fireEvent(window, new Event("mountainhut:tables-changed"));

    await waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Could not refresh slots and tables.",
        unexpectedError,
      );
    });
  } finally {
    promiseAllSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  }
});

// CALENDAR NAVIGATION

test("supports daily and weekly calendar navigation", async () => {
  stubSlots({
    slots: [
      SOURCE_SLOT,
      {
        ...SOURCE_SLOT,
        id: 11,
        date: shiftedDate(7),
        startTime: "19:00:00",
        meal: "DINNER",
      },
    ],
  });

  render(<SlotsManager />);

  await screen.findByText("12:00");

  const dayButton = screen.getByRole("button", {
    name: "Day",
    exact: true,
  });

  const weekButton = screen.getByRole("button", {
    name: "Week",
    exact: true,
  });

  expect(weekButton)
    .toHaveAttribute("aria-pressed", "true");

  fireEvent.click(dayButton);

  expect(dayButton)
    .toHaveAttribute("aria-pressed", "true");

  expect(weekButton)
    .toHaveAttribute("aria-pressed", "false");

  expect(screen.getByText("12:00"))
    .toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {
    name: "Next period",
  }));

  expect(screen.getByText(
    /No slots scheduled for this day/,
  )).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {
    name: "Previous period",
  }));

  expect(screen.getByText("12:00"))
    .toBeInTheDocument();

  fireEvent.click(weekButton);

  fireEvent.click(screen.getByRole("button", {
    name: "Next period",
  }));

  expect(screen.getByText("19:00"))
    .toBeInTheDocument();

  expect(screen.queryByText("12:00", { exact: true }))
    .not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {
    name: "Next period",
  }));

  expect(screen.getByText(
    /No slots scheduled for this week/,
  )).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {
    name: "Today",
  }));

  expect(screen.getByText("12:00"))
    .toBeInTheDocument();

  // Calendar navigation is entirely client-side.
  expect(fetch).toHaveBeenCalledTimes(2);
});

// MISSING TABLE INFORMATION

test.each([undefined, []])(
  "renders and edits slots without assigned tables (%j)",
  async (tables) => {
    stubSlots({
      slots: [{
        ...SOURCE_SLOT,
        tables,
      }],
    });

    render(<SlotsManager />);

    const cell = await screen.findByText("12:00");

    expect(within(cell.closest("tr")).getByText("-"))
      .toBeInTheDocument();

    expect(
      screen.queryByLabelText("Copy tables from previous slot"),
    ).not.toBeInTheDocument();

    await editSourceSlot();

    expect(screen.queryByLabelText("Selected tables"))
      .not.toBeInTheDocument();

    expect(screen.getByRole("checkbox", {
      name: /Table 1/,
    })).not.toBeChecked();

    submitSlotForm();

    expect(screen.getByRole("alert"))
      .toHaveTextContent("Select at least one table.");

    expectNoWriteRequests();
  },
);

// COPY TABLE ERRORS

test.each([
  {
    error: new Error("Source slot no longer exists"),
    expectedMessage: "Source slot no longer exists",
  },
  {
    error: {},
    expectedMessage: "Could not copy tables from that slot.",
  },
])(
  "handles errors when copying tables ($expectedMessage)",
  async ({ error, expectedMessage }) => {
    const otherSlot = {
      ...SOURCE_SLOT,
      id: 11,
      startTime: "19:00:00",
      tables: [TABLES[1]],
    };

    stubSlots({
      slots: [SOURCE_SLOT, otherSlot],
      handlers: {
        [`POST /api/slots/${SOURCE_SLOT.id}/copy-tables`]:
          () => Promise.reject(error),
      },
    });

    render(<SlotsManager />);
    await waitForSlotsLoaded();

    await editSourceSlot();

    const source = screen.getByLabelText(
      "Copy tables from previous slot",
    );

    fireEvent.change(source, {
      target: { value: String(otherSlot.id) },
    });

    fireEvent.click(screen.getByRole("button", {
      name: "Copy",
      exact: true,
    }));

    expect(await screen.findByRole("alert"))
      .toHaveTextContent(expectedMessage);

    expect(screen.getByRole("button", {
      name: "Copy",
      exact: true,
    })).toBeEnabled();

    // Failed copying must preserve the previous selection.
    expect(screen.getByRole("checkbox", {
      name: /Table 1/,
    })).toBeChecked();

    expect(screen.getByRole("checkbox", {
      name: /Table 2/,
    })).not.toBeChecked();
  },
);

// OBSOLETE COPY SOURCE

test("rejects a selected source slot that no longer has assigned tables", async () => {
  const otherSlot = {
    ...SOURCE_SLOT,
    id: 11,
    startTime: "19:00:00",
    tables: [TABLES[1]],
  };

  let currentSlots = [SOURCE_SLOT, otherSlot];

  stubSlots({
    handlers: {
      "GET /api/slots": () => jsonResponse(200, currentSlots),
    },
  });

  render(<SlotsManager />);
  await waitForSlotsLoaded();

  fireEvent.change(
    screen.getByLabelText("Copy tables from previous slot"),
    {
      target: { value: String(SOURCE_SLOT.id) },
    },
  );

  // The selected source loses its tables after a configuration change.
  currentSlots = [
    { ...SOURCE_SLOT, tables: [] },
    otherSlot,
  ];

  fireEvent(window, new Event("mountainhut:tables-changed"));

  await waitFor(() => {
    const options = within(
      screen.getByLabelText("Copy tables from previous slot"),
    ).getAllByRole("option");

    expect(options).toHaveLength(2);
  });

  fireEvent.click(screen.getByRole("button", {
    name: "Copy",
    exact: true,
  }));

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Selected source slot has no tables assigned.",
  );

  expectNoWriteRequests();
});

test("handles entering and cancelling edit mode without available tables", async () => {
  stubSlots({
    slots: [SOURCE_SLOT],
    tables: [],
  });

  render(<SlotsManager />);

  expect(await screen.findByText(
    "No tables available. Add tables in the Tables manager first.",
  )).toBeInTheDocument();

  await editSourceSlot();

  expect(screen.getByRole("heading", {
    name: "Edit the slot",
  })).toBeInTheDocument();

  expect(screen.queryByRole("checkbox"))
    .not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {
    name: "Cancel",
  }));

  expect(screen.getByRole("heading", {
    name: "Add a slot",
  })).toBeInTheDocument();

  expect(screen.getByLabelText("Date")).toHaveValue("");
  expect(screen.getByLabelText("Start time")).toHaveValue("");

  expectNoWriteRequests();
});

test("handles a copy source removed after refreshing slots", async () => {
  const otherSlot = {
    ...SOURCE_SLOT,
    id: 11,
    startTime: "19:00:00",
    tables: [TABLES[1]],
  };

  let currentSlots = [SOURCE_SLOT, otherSlot];

  stubSlots({
    handlers: {
      "GET /api/slots": () => jsonResponse(200, currentSlots),
    },
  });

  render(<SlotsManager />);
  await waitForSlotsLoaded();

  fireEvent.change(
    screen.getByLabelText("Copy tables from previous slot"),
    {
      target: { value: String(SOURCE_SLOT.id) },
    },
  );

  // Remove the selected source from the refreshed slot list.
  currentSlots = [otherSlot];

  fireEvent(window, new Event("mountainhut:tables-changed"));

  await waitFor(() => {
    const source = screen.getByLabelText(
      "Copy tables from previous slot",
    );

    expect(within(source).getAllByRole("option"))
      .toHaveLength(2);
  });

  fireEvent.click(screen.getByRole("button", {
    name: "Copy",
    exact: true,
  }));

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Selected source slot has no tables assigned.",
  );

  expectNoWriteRequests();
});